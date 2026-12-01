import { PcmCapture } from '../shared/voice.ts';
import type { VoiceInputSource } from '../shared/voice.ts';

export interface G2VoiceCallbacks {
  listening(source: VoiceInputSource): void;
  transcribing(source: VoiceInputSource): void;
  complete(pcm: Uint8Array, source: VoiceInputSource): Promise<void>;
  failed(message: string): void;
}

export class G2VoiceSession {
  private capture: PcmCapture | null = null;
  private source: VoiceInputSource = 'EVEN_HUB_AUDIO_UNVERIFIED';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopping: Promise<void> | null = null;
  private readonly control: (open: boolean) => Promise<boolean>;
  private readonly callbacks: G2VoiceCallbacks;
  private readonly timeoutMs: number;

  constructor(control: (open: boolean) => Promise<boolean>, callbacks: G2VoiceCallbacks, timeoutMs = 15_000) {
    this.control = control;
    this.callbacks = callbacks;
    this.timeoutMs = timeoutMs;
  }

  async start(source: VoiceInputSource): Promise<void> {
    if (this.capture || this.stopping) return;
    this.source = source;
    const opened = await this.control(true).catch(() => false);
    if (!opened) { this.callbacks.failed('Microphone activation failed.'); return; }
    this.capture = new PcmCapture(16_000, this.timeoutMs);
    this.callbacks.listening(source);
    this.timer = setTimeout(() => { void this.stop(); }, this.timeoutMs);
  }

  append(frame: Uint8Array): void {
    if (!this.capture) return;
    try { this.capture.append(frame); }
    catch (error) { this.cancel(error instanceof Error ? error.message : 'Audio capture failed.'); }
  }

  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    const capture = this.capture;
    if (!capture) return Promise.resolve();
    this.capture = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const source = this.source;
    this.stopping = this.control(false).catch(() => false).then(async () => {
      const pcm = capture.finish();
      if (!pcm.byteLength) { this.callbacks.failed('No audio was captured.'); return; }
      this.callbacks.transcribing(source);
      try { await this.callbacks.complete(pcm, source); }
      finally { pcm.fill(0); }
    }).catch(error => this.callbacks.failed(error instanceof Error ? error.message : 'Transcription failed.'))
      .finally(() => { this.stopping = null; });
    return this.stopping;
  }

  cancel(message = 'Voice input cancelled.'): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.capture?.cancel();
    this.capture = null;
    void this.control(false).catch(() => false);
    this.callbacks.failed(message);
  }
}
