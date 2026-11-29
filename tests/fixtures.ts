import type { KeyValueStore, VenueAdapter } from '../shared/adapter.ts';
import { PAIR } from '../shared/types.ts';
import type { OrderEvidence, Snapshot } from '../shared/types.ts';

export const clock = { epoch: 1_795_964_000_000 };
export const options = { writable: true, tolerance: '0', cap: '5000' };

export function memory(): KeyValueStore {
  const values = new Map<string, string>();
  return {
    get<T>(key: string): T | null {
      const value = values.get(key);
      return value ? JSON.parse(value) as T : null;
    },
    set<T>(key: string, value: T): void {
      values.set(key, JSON.stringify(value));
    },
  };
}

export function snapshot(patch: Partial<Snapshot> = {}, at = clock.epoch): Snapshot {
  return {
    mode: 'demo', pairId: PAIR, observedAt: at, spotObservedAt: at, perpObservedAt: at,
    priceObservedAt: at, ordersObservedAt: at, accountObservedAt: at, instrumentObservedAt: at,
    spotQty: '0.06', shortQty: '0.1', refPrice: '100000', askPrice: '100000',
    priceSource: 'BYBIT_INDEX', positionIdx: 0, openOrders: [], liabilities: [],
    fingerprint: JSON.stringify([patch.spotQty ?? '0.06', patch.shortQty ?? '0.1', patch.openOrders ?? []]),
    instrument: { step: '0.001', minQty: '0.001', maxMarketQty: '100', minNotional: '5', trading: true },
    ...patch,
  };
}

export function unknownEvidence(): OrderEvidence {
  return { orderId: null, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', fills: [], terminalAt: null };
}

export class FixtureVenue implements VenueAdapter {
  readonly mode = 'demo' as const;
  at = clock.epoch;
  patch: Partial<Snapshot> = {};
  submitted: { qty: string; link: string }[] = [];
  checks = 0;
  onRead: () => Promise<Snapshot> = async () => snapshot(this.patch, this.at);
  onSubmit: () => Promise<string> = async () => 'demo-order';
  onEvidence: () => Promise<OrderEvidence> = async () => unknownEvidence();

  read() { return this.onRead(); }
  submit(qty: string, link: string) {
    this.submitted.push({ qty, link });
    return this.onSubmit();
  }
  evidence() {
    this.checks++;
    return this.onEvidence();
  }
}
