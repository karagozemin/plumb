import { PlumbError } from './types.ts';

export type VoiceInputSource = 'G2_MIC' | 'SIMULATOR_MIC' | 'EVEN_HUB_AUDIO_UNVERIFIED' | 'BROWSER_MIC' | 'TYPED';
export type VoiceIntent =
  | { kind: 'BIGGEST_RISK' }
  | { kind: 'SHOW_PORTFOLIO' }
  | { kind: 'SHOW_HEDGE'; asset: 'BTC' | 'ETH' | 'SOL' }
  | { kind: 'WHY_BROKEN' }
  | { kind: 'WHAT_CHANGED' }
  | { kind: 'STRESS'; asset: 'BTC' | 'ETH' | 'SOL'; shockPct: '5' }
  | { kind: 'LIQUIDATION_BUFFER' }
  | { kind: 'FUNDING_COSTS' }
  | { kind: 'COMPARE_REPAIRS' }
  | { kind: 'PREPARE_REPAIR' }
  | { kind: 'LATEST_RECEIPT' }
  | { kind: 'CANCEL' }
  | { kind: 'UNKNOWN'; reason: string };

export interface VoiceCommand {
  transcript: string;
  source: VoiceInputSource;
  intent: VoiceIntent;
  evidenceIds: string[];
}

function normalize(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9%]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function asset(text: string): 'BTC' | 'ETH' | 'SOL' | null {
  if (/\b(btc|bitcoin)\b/.test(text)) return 'BTC';
  if (/\b(eth|ethereum)\b/.test(text)) return 'ETH';
  if (/\b(sol|solana)\b/.test(text)) return 'SOL';
  return null;
}

export function parseVoiceIntent(transcript: string): VoiceIntent {
  const text = normalize(transcript);
  if (!text) return { kind: 'UNKNOWN', reason: 'No command was recognized.' };
  if (/\b(confirm|approve|execute|submit|buy|sell|trade|send order)\b/.test(text)) {
    return { kind: 'UNKNOWN', reason: 'Voice cannot authorize or submit a financial action.' };
  }
  if (/^(cancel|stop|never mind|nevermind)$/.test(text)) return { kind: 'CANCEL' };
  if (/biggest risk|largest risk|riskiest/.test(text)) return { kind: 'BIGGEST_RISK' };
  if (/show (my )?portfolio|portfolio risk/.test(text)) return { kind: 'SHOW_PORTFOLIO' };
  const named = asset(text);
  if (named && /(show|open|inspect).*(hedge)|hedge.*(show|open|inspect)/.test(text)) return { kind: 'SHOW_HEDGE', asset: named };
  if (/why.*(hedge )?(break|broke|broken|drift)/.test(text)) return { kind: 'WHY_BROKEN' };
  if (/what changed|what moved/.test(text)) return { kind: 'WHAT_CHANGED' };
  if (named && /(lose|pnl|risk|happen)/.test(text) && /(rise|rises|up).*(5|five)|5%/.test(text)) {
    return { kind: 'STRESS', asset: named, shockPct: '5' };
  }
  if (/liquidation (buffer|distance)|distance.*liquidation/.test(text)) return { kind: 'LIQUIDATION_BUFFER' };
  if (/funding (cost|costs|rate|rates)|show.*funding/.test(text)) return { kind: 'FUNDING_COSTS' };
  if (/compare.*repair|repair options|repair alternatives/.test(text)) return { kind: 'COMPARE_REPAIRS' };
  if (/prepare.*repair|preview.*repair/.test(text)) return { kind: 'PREPARE_REPAIR' };
  if (/latest.*(receipt|execution)|show.*receipt/.test(text)) return { kind: 'LATEST_RECEIPT' };
  return { kind: 'UNKNOWN', reason: 'The command is outside the supported risk-inspection grammar.' };
}

export function voiceCommand(transcript: string, source: VoiceInputSource, evidenceIds: readonly string[] = []): VoiceCommand {
  if (!Array.isArray(evidenceIds) || evidenceIds.some(id => !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(id))) {
    throw new PlumbError('INVALID_VOICE_EVIDENCE', 'Voice evidence identifiers are invalid.');
  }
  return { transcript, source, intent: parseVoiceIntent(transcript), evidenceIds: [...evidenceIds] };
}

export class PcmCapture {
  private readonly chunks: Uint8Array[] = [];
  private bytes = 0;
  private closed = false;
  readonly sampleRate: number;
  readonly maxDurationMs: number;

  constructor(sampleRate = 16_000, maxDurationMs = 15_000) {
    this.sampleRate = sampleRate;
    this.maxDurationMs = maxDurationMs;
    if (sampleRate !== 16_000 || !Number.isSafeInteger(maxDurationMs) || maxDurationMs < 1_000 || maxDurationMs > 30_000) {
      throw new PlumbError('INVALID_AUDIO_CONFIG', 'PCM capture requires 16 kHz audio and a bounded timeout.');
    }
  }

  append(frame: Uint8Array): void {
    if (this.closed) throw new PlumbError('AUDIO_CLOSED', 'Audio capture is already closed.');
    if (!(frame instanceof Uint8Array) || frame.byteLength === 0 || frame.byteLength % 2 !== 0) {
      throw new PlumbError('INVALID_AUDIO_FRAME', 'Audio must be signed 16-bit little-endian PCM.');
    }
    const limit = this.sampleRate * 2 * this.maxDurationMs / 1_000;
    if (this.bytes + frame.byteLength > limit) throw new PlumbError('AUDIO_TIMEOUT', 'The recording reached its maximum duration.');
    const copy = frame.slice();
    this.chunks.push(copy);
    this.bytes += copy.byteLength;
  }

  finish(): Uint8Array {
    if (this.closed) throw new PlumbError('AUDIO_CLOSED', 'Audio capture is already closed.');
    this.closed = true;
    const value = new Uint8Array(this.bytes);
    let offset = 0;
    for (const chunk of this.chunks) { value.set(chunk, offset); offset += chunk.byteLength; chunk.fill(0); }
    this.chunks.length = 0;
    this.bytes = 0;
    return value;
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    for (const chunk of this.chunks) chunk.fill(0);
    this.chunks.length = 0;
    this.bytes = 0;
  }
}
