import { PlumbError } from './types.ts';

export interface StreamHealth {
  connected: boolean;
  reconciled: boolean;
  sequence: number | null;
  observedAt: number | null;
  heartbeatAt: number | null;
  reconnectAttempt: number;
  pollingRequired: boolean;
}

export class ReconciledStream<T> {
  private value: T | null = null;
  private state: StreamHealth = { connected: false, reconciled: false, sequence: null, observedAt: null,
    heartbeatAt: null, reconnectAttempt: 0, pollingRequired: true };
  private readonly eventIds = new Set<string>();
  private readonly staleMs: number;
  private readonly maxEventIds: number;

  constructor(staleMs: number, maxEventIds = 2_000) {
    this.staleMs = staleMs;
    this.maxEventIds = maxEventIds;
    if (!Number.isSafeInteger(staleMs) || staleMs < 100 || !Number.isSafeInteger(maxEventIds) || maxEventIds < 10) {
      throw new PlumbError('INVALID_STREAM_CONFIG', 'Stream freshness and dedupe limits are invalid.');
    }
  }

  snapshot(value: T, sequence: number, observedAt: number, now: number): void {
    this.validateTime(observedAt, now);
    if (!Number.isSafeInteger(sequence) || sequence < 0) throw new PlumbError('INVALID_STREAM_SEQUENCE', 'Snapshot sequence is invalid.');
    this.value = structuredClone(value);
    this.eventIds.clear();
    this.state = { connected: true, reconciled: true, sequence, observedAt, heartbeatAt: now,
      reconnectAttempt: 0, pollingRequired: false };
  }

  delta(eventId: string, sequence: number, observedAt: number, now: number, apply: (current: T) => T): boolean {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(eventId)) throw new PlumbError('INVALID_STREAM_EVENT', 'Stream event identity is invalid.');
    if (this.eventIds.has(eventId)) return false;
    this.validateTime(observedAt, now);
    if (!this.state.connected || !this.state.reconciled || this.value === null || this.state.sequence === null) {
      this.requirePolling();
      throw new PlumbError('STREAM_RECONCILIATION_REQUIRED', 'A REST snapshot is required before applying deltas.');
    }
    if (sequence !== this.state.sequence + 1) {
      this.requirePolling();
      throw new PlumbError('STREAM_SEQUENCE_GAP', 'Stream sequence is missing or out of order.');
    }
    this.value = structuredClone(apply(structuredClone(this.value)));
    this.state.sequence = sequence;
    this.state.observedAt = observedAt;
    this.state.heartbeatAt = now;
    this.eventIds.add(eventId);
    if (this.eventIds.size > this.maxEventIds) this.eventIds.delete(this.eventIds.values().next().value!);
    return true;
  }

  heartbeat(now: number): void {
    if (!Number.isSafeInteger(now) || now <= 0) throw new PlumbError('INVALID_STREAM_TIME', 'Heartbeat time is invalid.');
    if (this.state.connected) this.state.heartbeatAt = now;
  }

  disconnect(): void {
    this.state.connected = false;
    this.state.reconciled = false;
    this.state.pollingRequired = true;
    this.state.reconnectAttempt++;
  }

  health(now: number): StreamHealth & { fresh: boolean; reconnectDelayMs: number } {
    const observedAt = this.state.observedAt;
    const heartbeatAt = this.state.heartbeatAt;
    const fresh = this.state.connected && this.state.reconciled && observedAt !== null && heartbeatAt !== null &&
      now >= observedAt && now >= heartbeatAt && now - observedAt <= this.staleMs && now - heartbeatAt <= this.staleMs;
    return { ...this.state, fresh, reconnectDelayMs: Math.min(30_000, 500 * (2 ** Math.min(6, this.state.reconnectAttempt))) };
  }

  current(now: number): T {
    if (!this.health(now).fresh || this.value === null) throw new PlumbError('STREAM_STALE', 'Disconnected or stale stream data cannot support risk decisions.');
    return structuredClone(this.value);
  }

  private validateTime(observedAt: number, now: number): void {
    if (!Number.isSafeInteger(observedAt) || !Number.isSafeInteger(now) || observedAt <= 0 || observedAt > now) {
      throw new PlumbError('INVALID_STREAM_TIME', 'Stream observation time is invalid.');
    }
  }

  private requirePolling(): void {
    this.state.reconciled = false;
    this.state.pollingRequired = true;
  }
}
