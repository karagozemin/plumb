import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { PlumbError } from '../shared/types.ts';
import type { TranscriptionResult } from '../shared/transcription.ts';
import type { VoiceInputSource } from '../shared/voice.ts';

export interface PcmTranscriber {
  available: boolean;
  provider: string | null;
  transcribe(wav: Uint8Array, source: VoiceInputSource, consent: boolean): Promise<TranscriptionResult>;
}

const run = promisify(execFile);

function validAudio(wav: Uint8Array): void {
  if (wav.byteLength < 46 || wav.byteLength > 1_000_000) {
    throw new PlumbError('INVALID_AUDIO', 'Audio duration is empty or exceeds the limit.', 400);
  }
}

function transcript(value: string): string {
  const text = value.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map(line => line.trim())
    .filter(line => line && !/^\[.*-->.*\]$/.test(line)).join(' ').trim();
  if (!text || text.length > 500) {
    throw new PlumbError('TRANSCRIPTION_INVALID', 'The transcription provider returned invalid text.', 502);
  }
  return text;
}

export class ConfiguredPcmTranscriber implements PcmTranscriber {
  readonly available: boolean;
  readonly provider: string | null;
  private readonly endpoint: string | null;
  private readonly key: string;
  private readonly model: string;
  private readonly consentEnabled: boolean;
  private readonly localModel: string | null;
  private readonly localBinary: string;

  constructor(env: NodeJS.ProcessEnv) {
    const localModel = env.PLUMB_LOCAL_WHISPER_MODEL?.trim() || '';
    if (localModel && !isAbsolute(localModel)) throw new Error('PLUMB_LOCAL_WHISPER_MODEL must be an absolute path.');
    this.localModel = localModel || null;
    this.localBinary = env.PLUMB_LOCAL_WHISPER_BINARY?.trim() || 'whisper-cli';
    const configured = env.PLUMB_STT_ENDPOINT?.trim() || '';
    if (configured) {
      const url = new URL(configured);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
        throw new Error('PLUMB_STT_ENDPOINT must be an exact HTTPS endpoint without embedded credentials.');
      }
      this.endpoint = url.toString();
    } else this.endpoint = null;
    this.key = env.PLUMB_STT_API_KEY || '';
    this.model = env.PLUMB_STT_MODEL || 'whisper-1';
    this.consentEnabled = env.PLUMB_REMOTE_TRANSCRIPTION_CONSENT === 'true';
    const remoteAvailable = this.endpoint !== null && this.key.length >= 16 && this.consentEnabled;
    this.available = this.localModel !== null || remoteAvailable;
    this.provider = this.localModel ? 'whisper.cpp/local' : remoteAvailable && this.endpoint
      ? new URL(this.endpoint).hostname : null;
  }

  async transcribe(wav: Uint8Array, source: VoiceInputSource, consent: boolean): Promise<TranscriptionResult> {
    validAudio(wav);
    if (this.localModel) return this.transcribeLocal(wav, source);
    if (!this.available || !this.endpoint) throw new PlumbError('TRANSCRIPTION_UNAVAILABLE', 'Remote transcription is not configured.', 503);
    if (!consent) throw new PlumbError('TRANSCRIPTION_CONSENT_REQUIRED', 'Remote transcription requires explicit consent.', 403);
    const form = new FormData();
    form.set('model', this.model);
    form.set('response_format', 'json');
    const audio = Uint8Array.from(wav).buffer;
    form.set('file', new Blob([audio], { type: 'audio/wav' }), 'plumb-voice.wav');
    const response = await fetch(this.endpoint, { method: 'POST', headers: { Authorization: `Bearer ${this.key}` },
      body: form, signal: AbortSignal.timeout(20_000), redirect: 'error' }).catch(() => null);
    if (!response) throw new PlumbError('TRANSCRIPTION_UNRESOLVED', 'The transcription provider did not return a definitive response.', 502);
    if (!response.ok) throw new PlumbError('TRANSCRIPTION_REJECTED', 'The transcription provider rejected the audio.', 502);
    const result = await response.json().catch(() => null) as { text?: unknown } | null;
    const text = transcript(typeof result?.text === 'string' ? result.text : '');
    const provider = new URL(this.endpoint).hostname;
    const evidenceId = `stt:${randomUUID()}:${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
    return { text, provider, evidenceId, remote: true, source };
  }

  private async transcribeLocal(wav: Uint8Array, source: VoiceInputSource): Promise<TranscriptionResult> {
    const model = this.localModel!;
    const metadata = await stat(model).catch(() => null);
    if (!metadata?.isFile()) throw new PlumbError('TRANSCRIPTION_UNAVAILABLE', 'The configured local Whisper model is unavailable.', 503);
    const directory = await mkdtemp(join(tmpdir(), 'plumb-stt-'));
    const audio = join(directory, 'voice.wav');
    try {
      await writeFile(audio, wav, { mode: 0o600, flag: 'wx' });
      const { stdout } = await run(this.localBinary, ['-m', model, '-f', audio, '-l', 'en', '-nt', '-np', '-nf',
        '--prompt', 'What is my biggest risk? Why did my hedge break? Show funding costs. Compare repair options. Prepare a repair.'],
      { timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true }).catch(() => {
        throw new PlumbError('TRANSCRIPTION_UNRESOLVED', 'Local Whisper did not return a definitive transcript.', 502);
      });
      const text = transcript(stdout);
      const evidenceId = `stt:${randomUUID()}:${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
      return { text, provider: 'whisper.cpp/local', evidenceId, remote: false, source };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
