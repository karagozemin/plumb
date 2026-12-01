import { D, decimal, positive } from './hedge.ts';
import { measureAssignedHedge } from './portfolio.ts';
import type { AssignedHedgeRisk, HedgeObservation } from './portfolio.ts';
import type { AuthenticatedHedgeRead } from './portfolio.ts';
import type { HedgeAssignment } from './registry.ts';
import type { KeyValueStore } from './adapter.ts';
import type { ExecutionState, Fill, OrderEvidence } from './types.ts';
import { PlumbError } from './types.ts';
import type { V2RepairPreview, V2PreviewStore } from './v2-repair.ts';
import type { ExecutionBounds, ReduceShortQuote, ReduceSpotQuote } from './liquidity.ts';

export interface V2ExecutionRecord {
  id: string;
  assignment: HedgeAssignment;
  preview: V2RepairPreview;
  linkId: string;
  orderId: string | null;
  state: ExecutionState;
  exchangeStatus: string | null;
  fills: Fill[];
  filledQty: string;
  startedAt: number;
  updatedAt: number;
  after: HedgeObservation | null;
  afterRisk: AssignedHedgeRisk | null;
  note: string;
}

interface V2Journal {
  latest: string | null;
  records: Record<string, V2ExecutionRecord>;
  consumedGrants: string[];
}

export interface V2ExecutionVenue {
  repairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; quote: ReduceShortQuote;
  }>;
  spotRepairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; instrument: import('./types.ts').Instrument; quote: ReduceSpotQuote;
  }>;
  submitAssignedReduceShort(assignment: HedgeAssignment, qty: string, linkId: string,
    maxSlippageBps: string, priceBound: string): Promise<string>;
  assignedOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    startedAt: number): Promise<OrderEvidence>;
  submitAssignedSpotReduction(assignment: HedgeAssignment, qty: string, linkId: string,
    maxSlippageBps: string, priceFloor: string): Promise<string>;
  assignedSpotOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    startedAt: number): Promise<OrderEvidence>;
  readAssignedHedges(assignments: readonly HedgeAssignment[]): Promise<AuthenticatedHedgeRead[]>;
}

export interface V2ExecutionOptions {
  writable: boolean;
  feeBps: string;
  grant?: { id: string; assignmentId: string; qty: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT' };
  now?: () => number;
  uuid?: () => string;
}

const unresolvedStates: ExecutionState[] = ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'];

export class V2ExecutionService {
  private readonly venue: V2ExecutionVenue;
  private readonly store: KeyValueStore;
  private readonly previews: V2PreviewStore;
  private readonly options: V2ExecutionOptions;
  private readonly now: () => number;
  private readonly uuid: () => string;
  private action = Promise.resolve();

  constructor(venue: V2ExecutionVenue, store: KeyValueStore, previews: V2PreviewStore, options: V2ExecutionOptions) {
    this.venue = venue;
    this.store = store;
    this.previews = previews;
    this.options = options;
    this.now = options.now ?? Date.now;
    this.uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
  }

  private journal(): V2Journal {
    return this.store.get<V2Journal>('v2-execution-journal') ?? { latest: null, records: {}, consumedGrants: [] };
  }

  private save(record: V2ExecutionRecord, consumeGrant = false): void {
    const journal = this.journal();
    journal.latest = record.id;
    journal.records[record.id] = structuredClone(record);
    const grant = this.options.grant;
    if (consumeGrant && grant && !journal.consumedGrants.includes(grant.id)) journal.consumedGrants.push(grant.id);
    this.store.set('v2-execution-journal', journal);
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.action.then(work);
    this.action = result.then(() => undefined, () => undefined);
    return result;
  }

  get(id: string): V2ExecutionRecord | null {
    return this.journal().records[id] ?? null;
  }

  latest(): V2ExecutionRecord | null {
    const journal = this.journal();
    return journal.latest ? journal.records[journal.latest] ?? null : null;
  }

  list(): V2ExecutionRecord[] {
    return Object.values(this.journal().records).sort((a, b) => b.startedAt - a.startedAt);
  }

  private assertAuthorized(preview: V2RepairPreview): void {
    const journal = this.journal();
    const unresolved = Object.values(journal.records).find(record => unresolvedStates.includes(record.state));
    if (unresolved) throw new PlumbError('UNKNOWN_OUTCOME', 'An unresolved V2 order locks new repairs.');
    if (!this.options.writable) throw new PlumbError('WRITES_DISABLED', 'V2 Demo writes are disabled.', 403);
    const grant = this.options.grant;
    if (!grant || journal.consumedGrants.includes(grant.id) || grant.action !== preview.action ||
        grant.assignmentId !== preview.assignmentId || !new D(decimal(grant.qty)).eq(preview.quote.qty)) {
      throw new PlumbError('DEMO_GRANT_MISMATCH', 'This one-use Demo authorization does not match the preview.', 403);
    }
  }

  private samePreflight(before: V2RepairPreview, current: { read: AuthenticatedHedgeRead; quote: ReduceShortQuote | ReduceSpotQuote;
    instrument?: import('./types.ts').Instrument }): boolean {
    const currentPriceBound = 'priceBound' in current.quote ? current.quote.priceBound : current.quote.priceFloor;
    const approvedPriceBound = 'priceBound' in before.quote ? before.quote.priceBound : before.quote.priceFloor;
    const priceSafe = 'priceBound' in before.quote
      ? new D(current.quote.worstFillPrice).lte(approvedPriceBound)
      : new D(current.quote.worstFillPrice).gte(approvedPriceBound);
    return current.read.observation.spotQty === before.observation.spotQty &&
      current.read.observation.shortQty === before.observation.shortQty &&
      current.read.observation.environment === before.environment &&
      JSON.stringify(current.instrument ?? current.read.instrument) === JSON.stringify(before.instrument) &&
      new D(current.quote.qty).eq(before.quote.qty) &&
      currentPriceBound.length > 0 && priceSafe &&
      new D(current.quote.grossNotionalUsdt).lte(before.bounds.maxNotionalUsdt);
  }

  confirm(id: string, assignment: HedgeAssignment): Promise<V2ExecutionRecord> {
    return this.serial(async () => {
      const existing = this.get(id);
      if (existing) return existing;
      const preview = this.previews.get(id);
      if (!preview || preview.assignmentId !== assignment.id || preview.pairId !== assignment.pairId ||
          preview.environment !== assignment.environment || this.now() >= preview.expiresAt) {
        throw new PlumbError('EXPIRED_TICKET', 'The V2 repair preview is missing, mismatched or expired.');
      }
      this.assertAuthorized(preview);
      const current = preview.action === 'REDUCE_SHORT'
        ? await this.venue.repairQuote(assignment, preview.bounds, this.options.feeBps)
        : await this.venue.spotRepairQuote(assignment, preview.bounds, this.options.feeBps);
      const startedAt = this.now();
      if (startedAt >= preview.expiresAt) throw new PlumbError('EXPIRED_TICKET', 'The preview expired during preflight.');
      const risk = measureAssignedHedge(assignment, current.read.observation, [], startedAt);
      if (risk.connection !== 'FRESH') throw new PlumbError('STALE_DATA', 'Fresh assigned hedge data is required.');
      if (risk.state !== (preview.action === 'REDUCE_SHORT' ? 'SHORT_EXCESS' : 'SPOT_EXCESS') ||
          !this.samePreflight(preview, current)) {
        throw new PlumbError('CHANGED_SNAPSHOT', 'Account, instrument or bounded book terms changed. Open a new preview.');
      }
      const execution: V2ExecutionRecord = {
        id, assignment: structuredClone(assignment), preview, linkId: 'plumb2-' + this.uuid().replaceAll('-', '').slice(0, 29),
        orderId: null, state: 'SUBMITTING', exchangeStatus: null, fills: [], filledQty: '0', startedAt,
        updatedAt: startedAt, after: null, afterRisk: null, note: 'Approval recorded durably. Submitting once.',
      };
      this.save(execution, true);
      let orderId: string;
      try {
        if (preview.action === 'REDUCE_SHORT' && 'priceBound' in preview.quote) {
          orderId = await this.venue.submitAssignedReduceShort(assignment, preview.quote.qty, execution.linkId,
            preview.bounds.maxSlippageBps, preview.quote.priceBound);
        } else if (preview.action === 'REDUCE_SPOT' && 'priceFloor' in preview.quote) {
          orderId = await this.venue.submitAssignedSpotReduction(assignment, preview.quote.qty, execution.linkId,
            preview.bounds.maxSlippageBps, preview.quote.priceFloor);
        } else {
          throw new PlumbError('MALFORMED_PREVIEW', 'The persisted repair action and quote do not agree.', 500);
        }
      } catch (error) {
        const rejected = error instanceof PlumbError && error.code === 'EXCHANGE_REJECTED';
        const next = { ...execution, state: rejected ? 'REJECTED' as const : 'UNKNOWN_OUTCOME' as const,
          updatedAt: this.now(), note: rejected ? error.message : 'Submission outcome is ambiguous. New writes remain locked.' };
        this.save(next);
        return next;
      }
      const accepted = { ...execution, orderId, state: 'ACCEPTED' as const, updatedAt: this.now(),
        note: 'Order accepted. Independent verification pending.' };
      this.save(accepted);
      return this.reconcileRecord(accepted);
    });
  }

  reconcile(id: string): Promise<V2ExecutionRecord> {
    return this.serial(async () => {
      const record = this.get(id);
      if (!record) throw new PlumbError('NOT_FOUND', 'V2 execution not found.', 404);
      if (!unresolvedStates.includes(record.state)) return record;
      return this.reconcileRecord(record);
    });
  }

  private waiting(record: V2ExecutionRecord, note: string): V2ExecutionRecord {
    const state = record.state === 'UNKNOWN_OUTCOME' ? 'UNKNOWN_OUTCOME' :
      new D(record.filledQty).gt(0) ? 'PARTIAL' : 'VERIFYING';
    return { ...record, state, updatedAt: this.now(), note };
  }

  private async reconcileRecord(record: V2ExecutionRecord): Promise<V2ExecutionRecord> {
    let evidence: OrderEvidence;
    try {
      evidence = record.preview.action === 'REDUCE_SHORT'
        ? await this.venue.assignedOrderEvidence(record.assignment, record.linkId, record.orderId, record.startedAt)
        : await this.venue.assignedSpotOrderEvidence(record.assignment, record.linkId, record.orderId, record.startedAt);
    } catch {
      const next = this.waiting(record, 'Order evidence is unavailable. New writes remain locked.');
      this.save(next);
      return next;
    }
    if (record.orderId && evidence.orderId && record.orderId !== evidence.orderId) {
      const next = this.waiting(record, 'Order identity conflict. New writes remain locked.');
      this.save(next);
      return next;
    }
    const byId = new Map(record.fills.map(fill => [fill.id, fill]));
    for (const fill of evidence.fills) {
      const prior = byId.get(fill.id);
      let fillQty: string;
      let fillPrice: string;
      try { fillQty = positive(fill.qty); fillPrice = positive(fill.price); }
      catch {
        const next = this.waiting(record, 'Conflicting fill evidence.');
        this.save(next);
        return next;
      }
      const priceWithinApproval = record.preview.action === 'REDUCE_SHORT' && 'priceBound' in record.preview.quote
        ? new D(fillPrice).lte(record.preview.quote.priceBound)
        : record.preview.action === 'REDUCE_SPOT' && 'priceFloor' in record.preview.quote
          ? new D(fillPrice).gte(record.preview.quote.priceFloor) : false;
      if (!fill.id || !Number.isSafeInteger(fill.at) || fill.at < record.startedAt - 5_000 || fill.at > this.now() + 5_000 ||
          !fillQty || !fillPrice || !priceWithinApproval ||
          (prior && JSON.stringify(prior) !== JSON.stringify(fill))) {
        const next = this.waiting(record, 'Conflicting fill evidence.');
        this.save(next);
        return next;
      }
      byId.set(fill.id, fill);
    }
    const fills = [...byId.values()];
    const filled = fills.reduce((sum, fill) => sum.plus(fill.qty), new D(0));
    const next = { ...record, orderId: evidence.orderId ?? record.orderId, exchangeStatus: evidence.exchangeStatus,
      fills, filledQty: filled.toFixed(), updatedAt: this.now() };
    const terminal = !['OPEN', 'UNKNOWN'].includes(evidence.state) && evidence.terminalAt !== null &&
      Number.isSafeInteger(evidence.terminalAt) && evidence.terminalAt >= record.startedAt - 5_000 &&
      evidence.terminalAt <= this.now() + 5_000;
    if (!terminal || !next.orderId || !filled.eq(evidence.cumulativeQty) || filled.gt(record.preview.quote.qty) ||
        (evidence.state === 'FILLED' && !filled.eq(record.preview.quote.qty))) {
      const waiting = this.waiting(next, 'Waiting for a terminal order and matching fills.');
      this.save(waiting);
      return waiting;
    }
    let afterRead: AuthenticatedHedgeRead | undefined;
    try { [afterRead] = await this.venue.readAssignedHedges([record.assignment]); }
    catch { /* keep unresolved */ }
    if (!afterRead) {
      const waiting = this.waiting(next, 'Terminal order found; fresh account corroboration is pending.');
      this.save(waiting);
      return waiting;
    }
    const after = afterRead.observation;
    const afterRisk = measureAssignedHedge(record.assignment, after, [], this.now());
    const expectedShort = new D(record.preview.observation.shortQty).minus(record.preview.action === 'REDUCE_SHORT' ? filled : 0);
    const expectedSpot = new D(record.preview.observation.spotQty).minus(record.preview.action === 'REDUCE_SPOT' ? filled : 0);
    if (!expectedSpot.eq(after.spotQty) || !expectedShort.eq(after.shortQty)) {
      const waiting = this.waiting({ ...next, after, afterRisk }, 'Fresh account quantities do not corroborate the fills.');
      this.save(waiting);
      return waiting;
    }
    const partial = !filled.eq(record.preview.quote.qty);
    const result: V2ExecutionRecord = { ...next, after, afterRisk,
      state: filled.isZero() ? (evidence.state === 'REJECTED' ? 'REJECTED' : 'CANCELLED')
        : partial || afterRisk.drifted ? 'RESIDUAL_EXPOSURE' : 'VERIFIED',
      note: filled.isZero() ? 'Order ended without a fill; account refreshed.'
        : partial || afterRisk.drifted ? 'Terminal fill verified with residual exposure; no follow-up order sent.'
        : 'Terminal fills and fresh assigned account quantities agree.' };
    this.save(result);
    return result;
  }
}
