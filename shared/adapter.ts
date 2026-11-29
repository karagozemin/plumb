import type { Mode, OrderEvidence, Snapshot } from './types.ts';

export interface VenueAdapter {
  readonly mode: Mode;
  read(): Promise<Snapshot>;
  submit(qty: string, linkId: string): Promise<string>;
  evidence(linkId: string, orderId: string | null, startedAt: number): Promise<OrderEvidence>;
}

export interface KeyValueStore {
  get<T>(key: string): T | null;
  set<T>(key: string, value: T): void;
}
