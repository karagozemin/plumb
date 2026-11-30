import { createHash, randomUUID } from 'node:crypto';
import { PlumbError } from '../shared/types.ts';
import type { TranscriptionResult } from '../shared/transcription.ts';
import type { VoiceInputSource } from '../shared/voice.ts';

export interface PcmTranscriber {
  available: boolean;
  transcribe(wav: Uint8Array, source: VoiceInputSource, consent: boolean): Promise<TranscriptionResult>;
}

export class ConfiguredPcmTranscriber implements PcmTranscriber {
  readonly available: boolean;
  private readonly endpoint: string | null;
  private readonly key: string;
  private readonly model: string;
  private readonly consentEnabled: boolean;

  constructor(env: NodeJS.ProcessEnv) {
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
    this.available = this.endpoint !== null && this.key.length >= 16 && this.consentEnabled;
  }

  async transcribe(wav: Uint8Array, source: VoiceInputSource, consent: boolean): Promise<TranscriptionResult> {
    if (!this.available || !this.endpoint) throw new PlumbError('TRANSCRIPTION_UNAVAILABLE', 'Remote transcription is not configured.', 503);
    if (!consent) throw new PlumbError('TRANSCRIPTION_CONSENT_REQUIRED', 'Remote transcription requires explicit consent.', 403);
    if (wav.byteLength < 46 || wav.byteLength > 1_000_000) throw new PlumbError('INVALID_AUDIO', 'Audio duration is empty or exceeds the limit.', 400);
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
    const text = typeof result?.text === 'string' ? result.text.trim() : '';
    if (!text || text.length > 500) throw new PlumbError('TRANSCRIPTION_INVALID', 'The transcription provider returned invalid text.', 502);
    const provider = new URL(this.endpoint).hostname;
    const evidenceId = `stt:${randomUUID()}:${createHash('sha256').update(text).digest('hex').slice(0, 12)}`;
    return { text, provider, evidenceId, remote: true, source };
  }
}
