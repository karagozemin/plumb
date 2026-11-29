import { acceptableDrift, blankRisk, D, isFresh, measure, planRepair, positive } from './hedge.ts';
import { PAIR, PlumbError, SYMBOL, TICKET_MS, unresolved } from './types.ts';
import type { KeyValueStore, VenueAdapter } from './adapter.ts';
import type { Connection, Execution, Fill, HedgeStatus, OrderEvidence, Snapshot, Ticket } from './types.ts';

const POLL_MS = 2_500;
const RECONCILE_MS = 15_000;
const UNKNOWN_POLL_MS = 10_000;

interface Journal {
  latest: string | null;
  records: Record<string, Execution>;
  consumedDemoGrants?: string[];
}

export interface RepairOptions {
  tolerance: string;
  cap: string;
  writable: boolean;
  demoGrant?: { id: string; spot: string; short: string };
  now?: () => number;
  uuid?: () => string;
}

function unsupported(message: string): PlumbError {
  return new PlumbError('UNSUPPORTED_ACCOUNT', message);
}

export class RepairService {
  private readonly venue: VenueAdapter;
  private readonly store: KeyValueStore;
  private readonly options: RepairOptions;
  private readonly now: () => number;
  private readonly uuid: () => string;
  private snapshot: Snapshot | null = null;
  private connection: Connection = 'CONNECTING';
  private failure: PlumbError | null = null;
  private active: Ticket | null = null;
  private readPromise: Promise<Snapshot> | null = null;
  private lastRead = -Infinity;
  private stableFingerprint: string | null = null;
  private stableCount = 0;
  private previousStable: Snapshot | null = null;
  private incident: string | null = null;
  private action = Promise.resolve();
  private worker: Promise<void> | null = null;
  private workerFailure = false;
  private nextCheck = 0;

  constructor(venue: VenueAdapter, store: KeyValueStore, options: RepairOptions) {
    this.venue = venue;
    this.store = store;
    this.options = options;
    this.now = options.now ?? Date.now;
    this.uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
  }

  private journal(): Journal {
    return this.store.get<Journal>('journal') ?? { latest: null, records: {} };
  }

  private save(record: Execution, consumeGrant = false): void {
    const journal = this.journal();
    journal.latest = record.id;
    journal.records[record.id] = record;
    if (consumeGrant && this.options.demoGrant) {
      (journal.consumedDemoGrants ??= []).push(this.options.demoGrant.id);
    }
    this.store.set('journal', journal);
  }

  private get canWrite(): boolean {
    const grant = this.options.demoGrant;
    return this.options.writable &&
      (!grant || !this.journal().consumedDemoGrants?.includes(grant.id));
  }

  private plan(snapshot: Snapshot) {
    const grant = this.options.demoGrant;
    const plan = planRepair(snapshot, this.options.tolerance, this.options.cap);
    if (grant && (snapshot.mode !== 'demo' || !new D(snapshot.spotQty).eq(grant.spot) ||
        !new D(snapshot.shortQty).eq(grant.short) || !new D(plan.qty).eq(new D(grant.short).minus(grant.spot)))) {
      throw new PlumbError('DEMO_GRANT_MISMATCH', 'This Demo authorization covers a different hedge snapshot.', 403);
    }
    return plan;
  }

  execution(id: string): Execution | null {
    const journal = this.journal();
    return Object.hasOwn(journal.records, id) ? journal.records[id]! : null;
  }

  recentExecutions(): Execution[] {
    return Object.values(this.journal().records).sort((a, b) => b.startedAt - a.startedAt).slice(0, 12);
  }

  venueChanged(): void {
    this.lastRead = -Infinity;
    this.nextCheck = 0;
  }

  private latest(): Execution | null {
    const journal = this.journal();
    return journal.latest ? journal.records[journal.latest] ?? null : null;
  }

  private get registered(): boolean {
    return this.venue.mode === 'paper' || this.store.get('registered') === true;
  }

  private serial<T>(fn: () => Promise<T> | T): Promise<T> {
    const result = this.action.then(fn);
    this.action = result.then(() => undefined, () => undefined);
    return result;
  }

  async register(): Promise<void> {
    await this.serial(async () => {
      await this.capture(true);
      this.store.set('registered', true);
    });
  }

  private observe(snapshot: Snapshot): void {
    if (snapshot.fingerprint === this.stableFingerprint) {
      this.stableCount++;
    } else {
      this.stableFingerprint = snapshot.fingerprint;
      this.stableCount = 1;
    }
    if (this.stableCount === 2) {
      const previous = this.previousStable;
      const spotChanged = previous && previous.spotQty !== snapshot.spotQty;
      const shortChanged = previous && previous.shortQty !== snapshot.shortQty;
      this.incident = spotChanged && shortChanged ? 'Both leg quantities changed'
        : spotChanged ? 'Spot balance ' + (new D(snapshot.spotQty).lt(previous!.spotQty) ? 'decreased' : 'increased')
        : shortChanged ? 'Short position ' + (new D(snapshot.shortQty).lt(previous!.shortQty) ? 'decreased' : 'increased')
        : this.incident;
      this.previousStable = snapshot;
    }
  }

  private async capture(force = false): Promise<Snapshot> {
    if (this.readPromise) {
      if (!force) return this.readPromise;
      await this.readPromise.catch(() => undefined);
      return this.capture(true);
    }
    const reading = this.venue.read().then(snapshot => {
      if (!isFresh(snapshot, this.now())) {
        throw new PlumbError('STALE_DATA', 'Account observations are too old or too far apart.');
      }
      if (snapshot.mode !== this.venue.mode || snapshot.pairId !== PAIR || snapshot.positionIdx !== 0 ||
          snapshot.liabilities.length || !snapshot.instrument.trading) throw unsupported('The account or instrument is outside the supported model.');
      measure(snapshot, this.options.tolerance);
      this.snapshot = snapshot;
      this.connection = 'FRESH';
      this.failure = null;
      this.observe(snapshot);
      if (this.active && (this.active.before.fingerprint !== snapshot.fingerprint ||
          this.active.before.priceSource !== snapshot.priceSource ||
          !acceptableDrift(this.active.before.refPrice, snapshot.refPrice) ||
          !acceptableDrift(this.active.before.askPrice, snapshot.askPrice))) this.active = null;
      return snapshot;
    }).catch((error: unknown) => {
      const failure = error instanceof PlumbError ? error : new PlumbError('OFFLINE', 'The venue could not be reached.', 503);
      this.connection = failure.code === 'AUTH_ERROR' ? 'AUTH_ERROR'
        : failure.code === 'STALE_DATA' ? 'STALE'
        : failure.code === 'OFFLINE' || failure.code === 'RATE_LIMIT' ? 'OFFLINE'
        : this.snapshot ? 'STALE' : 'CONNECTING';
      if (failure.code === 'UNSUPPORTED_ACCOUNT') this.connection = 'FRESH';
      this.failure = failure;
      this.active = null;
      this.stableCount = 0;
      throw failure;
    }).finally(() => {
      this.lastRead = this.now();
      this.readPromise = null;
    });
    this.readPromise = reading;
    return reading;
  }

  private structure(): HedgeStatus {
    const now = this.now();
    const current = this.snapshot;
    const isUnsupported = this.failure?.code === 'UNSUPPORTED_ACCOUNT';
    const fresh = Boolean(current && !this.failure && this.connection === 'FRESH' && isFresh(current, now));
    const connection = this.connection === 'FRESH' && !fresh && !isUnsupported ? 'STALE' : this.connection;
    if (!fresh || (this.active && now >= this.active.expiresAt)) this.active = null;
    const risk = isUnsupported ? blankRisk('UNSUPPORTED') : fresh && this.registered && current
      ? measure(current, this.options.tolerance) : blankRisk();
    const execution = this.latest();
    const canWrite = this.canWrite;
    let repairBlock: string | null = null;
    if (this.workerFailure) repairBlock = 'Execution storage needs attention. Restart and reconcile.';
    else if (unresolved(execution)) repairBlock = 'An unresolved order locks new repairs.';
    else if (!this.registered) repairBlock = 'Register both hedge legs to start monitoring.';
    else if (!canWrite) repairBlock = 'Demo writes are disabled on this server.';
    else if (risk.state === 'SPOT_EXCESS') repairBlock = 'Spot excess is monitored only.';
    else if (fresh && current && risk.state === 'SHORT_EXCESS') {
      try { this.plan(current); }
      catch (error) { repairBlock = error instanceof PlumbError ? error.message : 'Repair is unavailable.'; }
    }
    return {
      mode: this.venue.mode, configured: true, canWrite, registered: this.registered,
      connection, risk, snapshot: isUnsupported || !this.registered ? null : current,
      snapshotAgeMs: current ? Math.max(0, now - current.observedAt) : null,
      reason: this.failure?.message ?? (connection === 'STALE' ? 'The most recent observation expired.' : null),
      stable: fresh && this.stableCount >= 2,
      incident: this.incident, repairBlock, execution, preview: this.active,
      tolerance: this.options.tolerance, cap: this.options.cap, serverTime: now,
    };
  }

  async status(): Promise<HedgeStatus> {
    this.kick();
    if (this.now() - this.lastRead >= POLL_MS && !this.worker) await this.capture().catch(() => undefined);
    return this.structure();
  }

  peek(): HedgeStatus {
    return this.structure();
  }

  async preview(pairId: string): Promise<Ticket> {
    return this.serial(async () => {
      if (pairId !== PAIR || !this.registered) throw new PlumbError('INVALID_PAIR', 'Register the supported BTC hedge first.');
      this.assertWritable();
      const before = await this.capture(true);
      const plan = this.plan(before);
      const createdAt = this.now();
      this.active = {
        id: this.uuid(), mode: this.venue.mode, pairId: PAIR, symbol: SYMBOL, side: 'Buy', reduceOnly: true,
        createdAt, expiresAt: createdAt + TICKET_MS, before, beforeRisk: measure(before, this.options.tolerance), ...plan,
      };
      return this.active;
    });
  }

  async cancel(ticketId: string): Promise<void> {
    await this.serial(() => {
      if (this.active?.id === ticketId) this.active = null;
    });
  }

  async changePaper(action: () => void): Promise<void> {
    await this.serial(async () => {
      if (this.venue.mode !== 'paper') throw new PlumbError('MODE_MISMATCH', 'Paper scenario is unavailable.', 404);
      if (unresolved(this.latest()) || this.worker) throw new PlumbError('UNKNOWN_OUTCOME', 'Wait for reconciliation before changing the scenario.');
      // Keep the prior observation so the next stable sample can identify the changed leg.
      this.active = null;
      this.stableCount = 0;
      action();
      const journal = this.journal();
      journal.latest = null;
      this.store.set('journal', journal);
      await this.capture(true);
    });
  }

  private assertWritable(): void {
    if (!this.canWrite) throw new PlumbError('WRITES_DISABLED', 'Demo writes are disabled on this server.', 403);
    if (this.workerFailure || this.worker || unresolved(this.latest())) {
      throw new PlumbError('UNKNOWN_OUTCOME', 'An unresolved order locks new repairs.');
    }
  }

  async confirm(id: string): Promise<Execution> {
    return this.serial(async () => {
      const existing = this.execution(id);
      if (existing) return existing;
      const ticket = this.active;
      if (!ticket || ticket.id !== id || ticket.mode !== this.venue.mode || !this.registered || this.now() >= ticket.expiresAt) {
        if (ticket?.id === id) this.active = null;
        throw new PlumbError('EXPIRED_TICKET', 'This approval is no longer active. Open a new preview.');
      }
      this.assertWritable();
      this.active = null;
      const current = await this.capture(true);
      if (this.now() >= ticket.expiresAt) throw new PlumbError('EXPIRED_TICKET', 'The approval expired during the account check.');
      if (current.openOrders.length) throw new PlumbError('CONFLICTING_ORDER', 'Resolve open BTC-related orders before repair.');
      if (current.fingerprint !== ticket.before.fingerprint || current.priceSource !== ticket.before.priceSource ||
          !acceptableDrift(ticket.before.refPrice, current.refPrice) || !acceptableDrift(ticket.before.askPrice, current.askPrice) ||
          JSON.stringify(ticket.before.instrument) !== JSON.stringify(current.instrument) ||
          this.plan(current).qty !== ticket.qty) {
        throw new PlumbError('CHANGED_SNAPSHOT', 'Account or market conditions changed. Open a new preview.');
      }
      const startedAt = this.now();
      if (!isFresh(current, startedAt)) throw new PlumbError('STALE_DATA', 'The preflight snapshot expired.');
      const execution: Execution = {
        id, ticket, linkId: 'plumb-' + this.uuid().replaceAll('-', '').slice(0, 30),
        orderId: null, state: 'SUBMITTING', exchangeStatus: null, fills: [], filledQty: '0',
        startedAt, updatedAt: startedAt, after: null, afterRisk: null, note: 'Approval recorded. Submitting once.',
      };
      this.save(execution, true);
      this.run(async () => {
        let result = execution;
        try {
          const orderId = await this.venue.submit(ticket.qty, execution.linkId);
          result = { ...execution, orderId, state: 'ACCEPTED', note: 'Order accepted. Checking fill evidence.' };
        } catch (error) {
          result = error instanceof PlumbError && error.code === 'EXCHANGE_REJECTED'
            ? { ...execution, state: 'REJECTED', note: error.message }
            : { ...execution, state: 'UNKNOWN_OUTCOME', note: 'Submission outcome is uncertain. Reconciling by order identity.' };
        }
        this.save({ ...result, updatedAt: this.now() });
        if (unresolved(result)) await this.reconcile(result);
        else await this.capture(true).catch(() => undefined);
      });
      return execution;
    });
  }

  private run(fn: () => Promise<void>): void {
    this.worker = fn().catch(() => { this.workerFailure = true; }).finally(() => { this.worker = null; });
  }

  private kick(): void {
    if (this.worker || this.workerFailure || this.now() < this.nextCheck) return;
    const record = this.latest();
    if (record && unresolved(record)) this.run(() => this.reconcile(record));
  }

  private async reconcile(record: Execution): Promise<void> {
    const now = this.now();
    let next: Execution;
    try {
      const evidence = await this.venue.evidence(record.linkId, record.orderId, record.startedAt);
      next = await this.evaluate(record, evidence);
    } catch {
      next = this.waiting(record, 'Order or account verification is unavailable.');
    }
    this.save({ ...next, updatedAt: this.now() });
    this.nextCheck = now + (next.state === 'UNKNOWN_OUTCOME' ? UNKNOWN_POLL_MS : 1_200);
  }

  private waiting(record: Execution, note: string): Execution {
    if (record.state === 'UNKNOWN_OUTCOME' || this.now() - record.startedAt >= RECONCILE_MS) {
      return { ...record, state: 'UNKNOWN_OUTCOME', note: note + ' New repairs remain locked.' };
    }
    const filled = new D(record.filledQty);
    const state = filled.gt(0) && filled.lt(record.ticket.qty) ? 'PARTIAL' : 'VERIFYING';
    return { ...record, state, note };
  }

  private async evaluate(record: Execution, evidence: OrderEvidence): Promise<Execution> {
    if (record.orderId && evidence.orderId && record.orderId !== evidence.orderId) {
      return this.waiting(record, 'Order identity could not be verified.');
    }
    const byId = new Map<string, Fill>(record.fills.map(fill => [fill.id, fill]));
    for (const fill of evidence.fills) {
      const previous = byId.get(fill.id);
      if (!fill.id || !Number.isSafeInteger(fill.at) || fill.at < record.startedAt - 5_000 || fill.at > this.now() + 5_000 ||
          !positive(fill.qty) || !positive(fill.price) ||
          (previous && JSON.stringify(previous) !== JSON.stringify(fill))) {
        return this.waiting(record, 'Conflicting fill evidence.');
      }
      byId.set(fill.id, fill);
    }
    const fills = [...byId.values()];
    const filledQty = fills.reduce((total, fill) => total.plus(fill.qty), new D(0));
    if (filledQty.gt(record.ticket.qty)) return this.waiting(record, 'Fill evidence exceeds the approved quantity.');
    const next = {
      ...record, orderId: evidence.orderId ?? record.orderId, exchangeStatus: evidence.exchangeStatus ?? record.exchangeStatus,
      fills, filledQty: filledQty.toFixed(),
    };
    if (evidence.state === 'UNKNOWN' || evidence.state === 'OPEN' || !next.orderId ||
        !Number.isSafeInteger(evidence.terminalAt) || evidence.terminalAt! < record.startedAt - 5_000 ||
        evidence.terminalAt! > this.now() + 5_000 || !filledQty.eq(evidence.cumulativeQty) ||
        (evidence.state === 'FILLED' && !filledQty.eq(record.ticket.qty)) ||
        (evidence.state === 'REJECTED' && filledQty.gt(0))) {
      return this.waiting(next, 'Waiting for a terminal order and matching execution records.');
    }

    let after: Snapshot;
    try { after = await this.capture(true); }
    catch { return this.waiting(next, 'The order is terminal. A fresh supported account view is pending.'); }
    const afterRisk = measure(after, this.options.tolerance);
    const result = { ...next, after, afterRisk };
    if (filledQty.isZero()) {
      const state = evidence.state === 'REJECTED' ? 'REJECTED' : 'CANCELLED';
      return { ...result, state, note: 'The order ended without a fill. Account data refreshed.' };
    }
    const expectedShort = new D(record.ticket.before.shortQty).minus(filledQty);
    if (after.openOrders.length || !expectedShort.eq(after.shortQty) ||
        after.spotQty !== record.ticket.before.spotQty || !isFresh(after, this.now())) {
      return this.waiting(result, 'Fresh quantities do not yet corroborate the fill or another order is open.');
    }
    if (afterRisk.state === 'BALANCED' || afterRisk.state === 'FLAT') {
      return { ...result, state: 'VERIFIED', note: 'Execution records and fresh account quantities agree.' };
    }
    return { ...result, state: 'RESIDUAL_EXPOSURE', note: 'The recovered account still has directional exposure. No follow-up order was sent.' };
  }
}
