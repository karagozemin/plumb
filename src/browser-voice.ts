import { PlumbError } from '../shared/types.ts';

export function pcm16FromFloat(samples: Float32Array, inputRate: number, outputRate = 16_000): Uint8Array {
  if (!Number.isFinite(inputRate) || inputRate < outputRate || outputRate !== 16_000 || samples.length === 0) {
    throw new PlumbError('INVALID_AUDIO_CONFIG', 'Browser audio must be non-empty mono PCM at 16 kHz or higher.');
  }
  const length = Math.floor(samples.length * outputRate / inputRate);
  const result = new Uint8Array(length * 2);
  const view = new DataView(result.buffer);
  for (let index = 0; index < length; index++) {
    const start = Math.floor(index * inputRate / outputRate);
    const end = Math.max(start + 1, Math.floor((index + 1) * inputRate / outputRate));
    let sum = 0;
    for (let source = start; source < end && source < samples.length; source++) sum += samples[source]!;
    const value = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    view.setInt16(index * 2, value < 0 ? Math.round(value * 0x8000) : Math.round(value * 0x7fff), true);
  }
  return result;
}

export class BrowserVoiceCapture {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private samples = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private limit: (() => void) | null = null;
  readonly maxDurationMs: number;

  constructor(maxDurationMs = 15_000) {
    if (!Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1_000 || maxDurationMs > 30_000) {
      throw new PlumbError('INVALID_AUDIO_CONFIG', 'Browser microphone duration must be bounded.');
    }
    this.maxDurationMs = maxDurationMs;
  }

  get active(): boolean { return this.context !== null; }

  async start(onLimit: () => void): Promise<{ label: string; sampleRate: number }> {
    if (this.active) throw new PlumbError('AUDIO_ACTIVE', 'Browser microphone capture is already active.');
    if (!navigator.mediaDevices?.getUserMedia) throw new PlumbError('MICROPHONE_UNAVAILABLE', 'Browser microphone access is unavailable.');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    }, video: false }).catch(() => null);
    if (!stream) throw new PlumbError('MICROPHONE_DENIED', 'Microphone access was not granted.');
    const context = new AudioContext({ latencyHint: 'interactive' });
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = event => {
      const copy = event.inputBuffer.getChannelData(0).slice();
      this.chunks.push(copy);
      this.samples += copy.length;
    };
    source.connect(processor);
    processor.connect(context.destination);
    this.context = context;
    this.stream = stream;
    this.source = source;
    this.processor = processor;
    this.limit = onLimit;
    this.timer = setTimeout(() => this.limit?.(), this.maxDurationMs);
    const track = stream.getAudioTracks()[0];
    return { label: track?.label || 'Browser microphone', sampleRate: context.sampleRate };
  }

  async stop(): Promise<Uint8Array> {
    const context = this.context;
    if (!context) throw new PlumbError('AUDIO_CLOSED', 'Browser microphone capture is not active.');
    const samples = new Float32Array(this.samples);
    let offset = 0;
    for (const chunk of this.chunks) { samples.set(chunk, offset); offset += chunk.length; chunk.fill(0); }
    const sampleRate = context.sampleRate;
    await this.close();
    try {
      if (samples.length < sampleRate / 4) throw new PlumbError('AUDIO_TOO_SHORT', 'Speak for at least a quarter second.');
      return pcm16FromFloat(samples, sampleRate);
    } finally {
      samples.fill(0);
    }
  }

  async cancel(): Promise<void> {
    for (const chunk of this.chunks) chunk.fill(0);
    await this.close();
  }

  private async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.limit = null;
    this.processor?.disconnect();
    this.source?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    const context = this.context;
    this.processor = null;
    this.source = null;
    this.stream = null;
    this.context = null;
    this.chunks = [];
    this.samples = 0;
    if (context && context.state !== 'closed') await context.close();
  }
}
