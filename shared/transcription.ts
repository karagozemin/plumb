import type { VoiceInputSource } from './voice.ts';

export interface TranscriptionResult {
  text: string;
  provider: string;
  evidenceId: string;
  remote: boolean;
  source: VoiceInputSource;
}

export interface SpeechTranscriber {
  transcribe(pcm: Uint8Array, source: VoiceInputSource): Promise<TranscriptionResult>;
}

export function pcm16Wav(pcm: Uint8Array, sampleRate = 16_000): Uint8Array {
  if (!(pcm instanceof Uint8Array) || pcm.byteLength === 0 || pcm.byteLength % 2 !== 0 || sampleRate !== 16_000) {
    throw new Error('PCM must be non-empty signed 16-bit 16 kHz audio.');
  }
  const result = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(result.buffer);
  const ascii = (offset: number, value: string) => [...value].forEach((char, index) => result[offset + index] = char.charCodeAt(0));
  ascii(0, 'RIFF'); view.setUint32(4, 36 + pcm.byteLength, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); ascii(36, 'data'); view.setUint32(40, pcm.byteLength, true);
  result.set(pcm, 44);
  return result;
}
