import type { AssignedHedgeRisk, HedgeObservation } from './portfolio.ts';
import type { ExecutionBounds, ReduceShortQuote, ReduceSpotQuote } from './liquidity.ts';
import type { HedgeAssignment } from './registry.ts';
import type { Instrument } from './types.ts';
import type { KeyValueStore } from './adapter.ts';
import { PlumbError } from './types.ts';

export interface V2RepairPreview {
  id: string;
  assignmentId: string;
  pairId: HedgeAssignment['pairId'];
  environment: HedgeAssignment['environment'];
  action: 'REDUCE_SHORT' | 'REDUCE_SPOT';
  createdAt: number;
  expiresAt: number;
  observation: HedgeObservation;
  risk: AssignedHedgeRisk;
  instrument: Instrument;
  bounds: ExecutionBounds;
  quote: ReduceShortQuote | ReduceSpotQuote;
}

const PREVIEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function validate(value: V2RepairPreview): V2RepairPreview {
  const quoteMatchesAction = value.action === 'REDUCE_SHORT'
    ? 'reduceOnly' in value.quote && value.quote.reduceOnly === true && value.quote.side === 'Buy'
    : 'inventoryOnly' in value.quote && value.quote.inventoryOnly === true && value.quote.side === 'Sell';
  if (!PREVIEW_ID.test(value.id) || value.assignmentId !== value.observation.assignmentId ||
      value.assignmentId !== value.risk.assignmentId || value.pairId !== value.risk.pairId ||
      value.environment !== value.observation.environment || value.environment !== value.risk.environment ||
      !Number.isSafeInteger(value.createdAt) || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= value.createdAt ||
      !quoteMatchesAction) {
    throw new PlumbError('CORRUPT_PREVIEW', 'The persisted V2 repair preview is invalid.', 500);
  }
  return structuredClone(value);
}

export class V2PreviewStore {
  private readonly store: KeyValueStore;
  private readonly key: string;

  constructor(store: KeyValueStore, key = 'v2-repair-previews') {
    this.store = store;
    this.key = key;
  }

  private records(): Record<string, V2RepairPreview> {
    const value = this.store.get<unknown>(this.key);
    if (value === null) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new PlumbError('CORRUPT_PREVIEW', 'The persisted V2 repair previews are invalid.', 500);
    }
    return Object.fromEntries(Object.entries(value).map(([id, preview]) => [id, validate(preview as V2RepairPreview)]));
  }

  save(value: V2RepairPreview): V2RepairPreview {
    const preview = validate(value);
    const records = this.records();
    records[preview.id] = preview;
    this.store.set(this.key, records);
    this.store.set(`${this.key}:active:${preview.assignmentId}`, preview.id);
    return structuredClone(preview);
  }

  get(id: string): V2RepairPreview | null {
    if (!PREVIEW_ID.test(id)) throw new PlumbError('INVALID_PREVIEW', 'V2 repair preview identity is invalid.', 400);
    return this.records()[id] ?? null;
  }

  active(assignmentId: string, now = Date.now()): V2RepairPreview | null {
    const id = this.store.get<string>(`${this.key}:active:${assignmentId}`);
    if (!id) return null;
    const preview = this.get(id);
    return preview && preview.expiresAt > now ? preview : null;
  }
}
