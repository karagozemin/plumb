import { D, decimal, positive } from './hedge.ts';
import { PlumbError } from './types.ts';
import type { KeyValueStore } from './adapter.ts';

export const HEDGE_ASSETS = ['BTC', 'ETH', 'SOL'] as const;
export type HedgeAsset = typeof HEDGE_ASSETS[number];
export type HedgeEnvironment = 'PUBLIC_DATA' | 'PAPER' | 'TESTNET' | 'AUTHENTICATED_DEMO';
export type HedgePairId = 'btc-spot-btcusdt-short' | 'eth-spot-ethusdt-short' | 'sol-spot-solusdt-short';

export interface HedgeDefinition {
  id: HedgePairId;
  asset: HedgeAsset;
  quote: 'USDT';
  spotSymbol: string;
  shortSymbol: string;
  instrumentType: 'LINEAR_PERPETUAL';
  positionMode: 'ONE_WAY';
  shortSide: 'Sell';
}

export const HEDGE_DEFINITIONS: Readonly<Record<HedgePairId, HedgeDefinition>> = Object.freeze({
  'btc-spot-btcusdt-short': Object.freeze({
    id: 'btc-spot-btcusdt-short', asset: 'BTC', quote: 'USDT', spotSymbol: 'BTCUSDT',
    shortSymbol: 'BTCUSDT', instrumentType: 'LINEAR_PERPETUAL', positionMode: 'ONE_WAY', shortSide: 'Sell',
  }),
  'eth-spot-ethusdt-short': Object.freeze({
    id: 'eth-spot-ethusdt-short', asset: 'ETH', quote: 'USDT', spotSymbol: 'ETHUSDT',
    shortSymbol: 'ETHUSDT', instrumentType: 'LINEAR_PERPETUAL', positionMode: 'ONE_WAY', shortSide: 'Sell',
  }),
  'sol-spot-solusdt-short': Object.freeze({
    id: 'sol-spot-solusdt-short', asset: 'SOL', quote: 'USDT', spotSymbol: 'SOLUSDT',
    shortSymbol: 'SOLUSDT', instrumentType: 'LINEAR_PERPETUAL', positionMode: 'ONE_WAY', shortSide: 'Sell',
  }),
});

export interface HedgeAssignment {
  id: string;
  pairId: HedgePairId;
  environment: HedgeEnvironment;
  venue: string;
  accountId: string;
  targetRatio: string;
  toleranceQty: string;
  driftThresholdQty: string;
  reservedSpotQty: string;
}

const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/;

function safeId(value: string, label: string): string {
  if (!SAFE_ID.test(value)) throw new PlumbError('INVALID_ASSIGNMENT', `${label} is invalid.`);
  return value;
}

export function definition(pairId: string): HedgeDefinition {
  if (!Object.hasOwn(HEDGE_DEFINITIONS, pairId)) {
    throw new PlumbError('UNSUPPORTED_INSTRUMENT', 'This hedge pair is not in the supported registry.');
  }
  return HEDGE_DEFINITIONS[pairId as HedgePairId];
}

export function spotResourceKey(assignment: HedgeAssignment): string {
  const pair = definition(assignment.pairId);
  return `${assignment.environment}:${assignment.venue}:${assignment.accountId}:wallet:${pair.asset}`;
}

export function shortResourceKey(assignment: HedgeAssignment): string {
  const pair = definition(assignment.pairId);
  return `${assignment.environment}:${assignment.venue}:${assignment.accountId}:position:${pair.shortSymbol}`;
}

export function validateAssignment(value: HedgeAssignment): HedgeAssignment {
  const pair = definition(value.pairId);
  safeId(value.id, 'Assignment ID');
  safeId(value.venue, 'Venue');
  safeId(value.accountId, 'Account identity');
  const ratio = new D(positive(value.targetRatio));
  if (ratio.gt(10)) throw new PlumbError('INVALID_ASSIGNMENT', 'The target hedge ratio is outside the supported range.');
  decimal(value.toleranceQty);
  decimal(value.driftThresholdQty);
  decimal(value.reservedSpotQty);
  if (!HEDGE_ASSETS.includes(pair.asset)) {
    throw new PlumbError('UNSUPPORTED_INSTRUMENT', 'The hedge asset is not supported.');
  }
  return structuredClone(value);
}

export class HedgeRegistry {
  private readonly assignments = new Map<string, HedgeAssignment>();

  constructor(initial: readonly HedgeAssignment[] = []) {
    for (const assignment of initial) this.register(assignment);
  }

  register(value: HedgeAssignment): HedgeAssignment {
    const assignment = validateAssignment(value);
    if (this.assignments.has(assignment.id)) {
      throw new PlumbError('DUPLICATE_ASSIGNMENT', 'This hedge assignment already exists.');
    }
    const spot = spotResourceKey(assignment);
    const short = shortResourceKey(assignment);
    for (const existing of this.assignments.values()) {
      if (spotResourceKey(existing) === spot) {
        throw new PlumbError('SHARED_SPOT_BALANCE', 'A spot wallet balance cannot be assigned to more than one hedge.');
      }
      if (shortResourceKey(existing) === short) {
        throw new PlumbError('SHARED_SHORT_POSITION', 'A derivative position cannot be assigned to more than one hedge.');
      }
    }
    this.assignments.set(assignment.id, assignment);
    return structuredClone(assignment);
  }

  remove(id: string): boolean {
    return this.assignments.delete(id);
  }

  get(id: string): HedgeAssignment | null {
    const assignment = this.assignments.get(id);
    return assignment ? structuredClone(assignment) : null;
  }

  list(): HedgeAssignment[] {
    return [...this.assignments.values()].map(assignment => structuredClone(assignment));
  }
}

export class HedgeRegistryStore {
  private readonly store: KeyValueStore;
  private readonly key: string;

  constructor(store: KeyValueStore, key = 'hedge-registry-v2') {
    this.store = store;
    this.key = key;
  }

  private registry(): HedgeRegistry {
    const stored = this.store.get<unknown>(this.key);
    if (stored === null) return new HedgeRegistry();
    if (!Array.isArray(stored)) throw new PlumbError('CORRUPT_REGISTRY', 'The persisted hedge registry is invalid.', 500);
    return new HedgeRegistry(stored as HedgeAssignment[]);
  }

  list(): HedgeAssignment[] {
    return this.registry().list();
  }

  get(id: string): HedgeAssignment | null {
    safeId(id, 'Assignment ID');
    return this.registry().get(id);
  }

  register(value: HedgeAssignment): HedgeAssignment {
    const registry = this.registry();
    const assignment = registry.register(value);
    this.store.set(this.key, registry.list());
    return assignment;
  }

  remove(id: string): boolean {
    safeId(id, 'Assignment ID');
    const registry = this.registry();
    const removed = registry.remove(id);
    if (removed) this.store.set(this.key, registry.list());
    return removed;
  }
}
