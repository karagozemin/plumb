import { PaperVenue } from '../shared/paper.ts';
import { RepairService } from '../shared/repair.ts';
import { PAIR, PlumbError } from '../shared/types.ts';
import type { Execution, HedgeStatus, Mode, Ticket } from '../shared/types.ts';
import type { KeyValueStore } from '../shared/adapter.ts';
import type { PortfolioPayload } from '../shared/portfolio.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import type { RiskEvent } from '../shared/events.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import type { V2ExecutionRecord } from '../shared/v2-execution.ts';
import { V2ExecutionService } from '../shared/v2-execution.ts';
import type { V2ExecutionVenue } from '../shared/v2-execution.ts';
import { V2PreviewStore } from '../shared/v2-repair.ts';
import { HEDGE_DEFINITIONS, definition } from '../shared/registry.ts';
import { measureAssignedHedge, portfolioOverview } from '../shared/portfolio.ts';
import type { AuthenticatedHedgeRead } from '../shared/portfolio.ts';
import { quoteReduceShort, quoteReduceSpot } from '../shared/liquidity.ts';
import type { ExecutionBounds, OrderBook, ReduceShortQuote, ReduceSpotQuote } from '../shared/liquidity.ts';
import type { Instrument, OrderEvidence } from '../shared/types.ts';
import { D } from '../shared/hedge.ts';
import { pcm16Wav } from '../shared/transcription.ts';
import type { TranscriptionResult } from '../shared/transcription.ts';
import type { VoiceInputSource } from '../shared/voice.ts';
import type { V3RiskPayload } from '../shared/v3-risk.ts';

export interface AppClient {
  readonly mode: Mode;
  readonly portfolioMode?: boolean;
  status(): Promise<HedgeStatus>;
  preview(): Promise<Ticket>;
  confirm(id: string): Promise<Execution>;
  cancel(id: string): Promise<void>;
  scenario(action: 'break' | 'reset'): Promise<void>;
  register(): Promise<HedgeStatus>;
  history?(): Promise<Execution[]>;
  portfolio?(): Promise<PortfolioPayload>;
  hedges?(): Promise<HedgeAssignment[]>;
  registerHedge?(input: {
    id: string; pairId: HedgeAssignment['pairId']; venue: string; targetRatio: string; toleranceQty: string;
    driftThresholdQty: string; reservedSpotQty: string; ownsBothLegs: true;
  }): Promise<HedgeAssignment>;
  events?(): Promise<RiskEvent[]>;
  eventsCsv?(): Promise<string>;
  previewV2?(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number; maxSlippageBps: string;
    maxFeeBps: string; maxNotionalUsdt: string }): Promise<V2RepairPreview>;
  confirmV2?(previewId: string): Promise<V2ExecutionRecord>;
  executionV2?(id: string): Promise<V2ExecutionRecord>;
  transcribeVoice?(pcm: Uint8Array, source: VoiceInputSource): Promise<TranscriptionResult>;
  v3Risks?(): Promise<V3RiskPayload>;
}

type PaperV2State = Record<string, { spot: string; short: string; price: string; instrument: Instrument }>;
type PaperV2Order = {
  orderId: string;
  qty: string;
  price: string;
  action: 'REDUCE_SHORT' | 'REDUCE_SPOT';
  at: number;
};
type PaperV2Orders = Record<string, PaperV2Order>;

export class EmbeddedV2Venue implements V2ExecutionVenue {
  private readonly store: KeyValueStore;
  private readonly assignments: readonly HedgeAssignment[];

  constructor(store: KeyValueStore, assignments: readonly HedgeAssignment[]) {
    this.store = store;
    this.assignments = assignments;
    if (!store.get('embedded-v2-state')) store.set<PaperV2State>('embedded-v2-state', {
      'paper-btc': { spot: '0.006', short: '0.010', price: '60000',
        instrument: { step: '0.001', priceStep: '0.1', minQty: '0.001', maxMarketQty: '10', minNotional: '5', trading: true } },
      'paper-eth': { spot: '1', short: '1', price: '3000',
        instrument: { step: '0.01', priceStep: '0.01', minQty: '0.01', maxMarketQty: '1000', minNotional: '5', trading: true } },
      'paper-sol': { spot: '10', short: '8', price: '100',
        instrument: { step: '0.1', priceStep: '0.001', minQty: '0.1', maxMarketQty: '10000', minNotional: '5', trading: true } },
    });
  }

  private state(): PaperV2State { return this.store.get<PaperV2State>('embedded-v2-state')!; }
  private orders(): PaperV2Orders { return this.store.get<PaperV2Orders>('embedded-v2-orders') ?? {}; }

  async readAssignedHedges(assignments: readonly HedgeAssignment[]): Promise<AuthenticatedHedgeRead[]> {
    const state = this.state();
    const at = Date.now();
    return assignments.map(assignment => {
      const current = state[assignment.id];
      if (!current || !this.assignments.some(value => value.id === assignment.id)) {
        throw new PlumbError('SOURCE_MISMATCH', 'The Paper assignment is unavailable.');
      }
      return { observation: { assignmentId: assignment.id, environment: assignment.environment,
        spotQty: current.spot, shortQty: current.short, refPrice: current.price,
        spotObservedAt: at, shortObservedAt: at, priceObservedAt: at, instrumentObservedAt: at,
        connection: 'FRESH', supported: true }, instrument: structuredClone(current.instrument) };
    });
  }

  private book(symbol: string, price: string): OrderBook {
    const mid = new D(price);
    return { symbol, observedAt: Date.now(),
      bids: [{ price: mid.minus(mid.times('0.0001')).toFixed(), qty: '100000' }],
      asks: [{ price: mid.plus(mid.times('0.0001')).toFixed(), qty: '100000' }] };
  }

  async repairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; quote: ReduceShortQuote;
  }> {
    const [read] = await this.readAssignedHedges([assignment]);
    const pair = definition(assignment.pairId);
    const risk = measureAssignedHedge(assignment, read!.observation, [], Date.now());
    if (risk.state !== 'SHORT_EXCESS' || !risk.targetMismatchQty || !risk.netQuantity) {
      throw new PlumbError('NO_REPAIR', 'This Paper hedge has no excess short exposure.');
    }
    const step = new D(read!.instrument.step);
    const qty = new D(risk.targetMismatchQty).div(step).floor().times(step).toFixed();
    return { read: read!, quote: quoteReduceShort({ symbol: pair.shortSymbol, qty,
      beforeNetQty: risk.netQuantity, referencePrice: read!.observation.refPrice, feeBps,
      instrument: read!.instrument, book: this.book(pair.shortSymbol, read!.observation.refPrice), bounds }) };
  }

  async spotRepairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; instrument: Instrument; quote: ReduceSpotQuote;
  }> {
    const [read] = await this.readAssignedHedges([assignment]);
    const pair = definition(assignment.pairId);
    return { read: read!, instrument: read!.instrument, quote: quoteReduceSpot({ symbol: pair.spotSymbol,
      spotQty: read!.observation.spotQty, shortQty: read!.observation.shortQty, targetRatio: assignment.targetRatio,
      reservedSpotQty: assignment.reservedSpotQty, referencePrice: read!.observation.refPrice, feeBps,
      instrument: read!.instrument, book: this.book(pair.spotSymbol, read!.observation.refPrice), bounds }) };
  }

  private submit(assignment: HedgeAssignment, qty: string, linkId: string, price: string,
    action: 'REDUCE_SHORT' | 'REDUCE_SPOT'): Promise<string> {
    const state = this.state();
    const current = state[assignment.id];
    const orders = this.orders();
    if (!current || orders[linkId]) throw new PlumbError('EXCHANGE_REJECTED', 'Paper order identity is unavailable.');
    const orderId = `paper-${linkId.slice(-12)}`;
    const order = { orderId, qty, price, action, at: Date.now() } satisfies PaperV2Order;
    // Persist evidence before mutating the account. A crash between these writes is
    // recoverable as an unresolved intent; it can never become an untraceable fill.
    orders[linkId] = order;
    this.store.set('embedded-v2-orders', orders);
    if (action === 'REDUCE_SHORT') current.short = new D(current.short).minus(qty).toFixed();
    else current.spot = new D(current.spot).minus(qty).toFixed();
    this.store.set('embedded-v2-state', state);
    return Promise.resolve(orderId);
  }

  submitAssignedReduceShort(assignment: HedgeAssignment, qty: string, linkId: string,
    _maxSlippageBps: string, priceBound: string): Promise<string> {
    return this.submit(assignment, qty, linkId, new D(priceBound).minus('0.1').toFixed(), 'REDUCE_SHORT');
  }

  submitAssignedSpotReduction(assignment: HedgeAssignment, qty: string, linkId: string,
    _maxSlippageBps: string, priceFloor: string): Promise<string> {
    return this.submit(assignment, qty, linkId, new D(priceFloor).plus('0.1').toFixed(), 'REDUCE_SPOT');
  }

  private evidence(linkId: string, orderId: string | null, action: 'REDUCE_SHORT' | 'REDUCE_SPOT'): Promise<OrderEvidence> {
    const pending = this.orders()[linkId];
    if (!pending || pending.action !== action || orderId && orderId !== pending.orderId) {
      return Promise.resolve({ orderId: null, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', fills: [], terminalAt: null });
    }
    return Promise.resolve({ orderId: pending.orderId, state: 'FILLED', exchangeStatus: 'PaperFilled',
      cumulativeQty: pending.qty, terminalAt: pending.at,
      fills: [{ id: `fill-${pending.orderId}`, qty: pending.qty, price: pending.price, at: pending.at }] });
  }

  assignedOrderEvidence(_assignment: HedgeAssignment, linkId: string, orderId: string | null): Promise<OrderEvidence> {
    return this.evidence(linkId, orderId, 'REDUCE_SHORT');
  }

  assignedSpotOrderEvidence(_assignment: HedgeAssignment, linkId: string, orderId: string | null): Promise<OrderEvidence> {
    return this.evidence(linkId, orderId, 'REDUCE_SPOT');
  }
}

export const modeLabel = (mode: Mode) => mode === 'paper' ? 'PAPER DEMO' : 'DEMO PORTFOLIO';

function sessionGet(key: string): string {
  try { return sessionStorage.getItem(key) ?? ''; } catch { return ''; }
}

function sessionSet(key: string, value: string): void {
  try { sessionStorage.setItem(key, value); } catch { /* Some host webviews disable storage. */ }
}

async function request<T>(path: string, body?: object, token?: string): Promise<T> {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch('./api/' + path, {
    method: body ? 'POST' : 'GET', headers, cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6_000), redirect: 'error',
  });
  if (!response.ok) {
    const issue = await response.json().catch(() => ({})) as { code?: string; message?: string };
    throw new PlumbError(issue.code ?? 'CONNECTION_ERROR', issue.message ?? 'Connection unavailable.', response.status);
  }
  return response.json() as Promise<T>;
}

async function requestText(path: string, token: string): Promise<string> {
  const response = await fetch('./api/' + path, {
    headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: AbortSignal.timeout(6_000), redirect: 'error',
  });
  if (!response.ok) {
    const issue = await response.json().catch(() => ({})) as { code?: string; message?: string };
    throw new PlumbError(issue.code ?? 'CONNECTION_ERROR', issue.message ?? 'Connection unavailable.', response.status);
  }
  return response.text();
}

export class RemoteClient implements AppClient {
  private current: Mode = 'paper';
  private paperId = '';
  private demoToken = sessionGet('plumb-demo-auth');
  private issuing: Promise<string> | null = null;

  constructor() {
    const fragment = new URLSearchParams(location.hash.slice(1));
    this.current = fragment.get('mode') === 'demo' || (!fragment.has('paper') && sessionGet('plumb-mode') === 'demo') ? 'demo' : 'paper';
    this.paperId = fragment.get('paper') || sessionGet('plumb-paper-session');
    if (this.paperId) sessionSet('plumb-paper-session', this.paperId);
    // The paper-only pairing code should not persist in navigation history.
    if (fragment.has('paper')) {
      sessionSet('plumb-mode', 'paper');
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  get mode(): Mode { return this.current; }

  switch(mode: Mode): void {
    this.current = mode;
    sessionSet('plumb-mode', mode);
  }

  unlock(token: string): void {
    this.demoToken = token;
    sessionSet('plumb-demo-auth', token);
  }

  lock(): void {
    this.unlock('');
  }

  modes() {
    return request<{ demoConfigured: boolean; demoReason: string | null; demoVenues: string[];
      transcription: { available: boolean; provider: string | null } }>('modes');
  }

  async paperUrl(): Promise<string> {
    const url = new URL(location.pathname, location.origin);
    url.hash = new URLSearchParams({ paper: await this.ensurePaper() }).toString();
    return url.toString();
  }

  private ensurePaper(): Promise<string> {
    if (this.paperId) return Promise.resolve(this.paperId);
    this.issuing ??= request<{ id: string }>('paper/session', {}).then(({ id }) => {
      sessionSet('plumb-paper-session', id);
      this.paperId = id;
      return id;
    }).finally(() => { this.issuing = null; });
    return this.issuing;
  }

  private async send<T>(path: string, body?: object): Promise<T> {
    const mode = this.current;
    const token = mode === 'paper' ? await this.ensurePaper() : this.demoToken;
    try {
      return await request<T>(mode + '/' + path, body, token);
    } catch (error) {
      if (mode === 'paper' && path === 'status' && error instanceof PlumbError && error.status === 401 && token === this.paperId) {
        this.paperId = '';
        sessionSet('plumb-paper-session', '');
        return request<T>('paper/status', undefined, await this.ensurePaper());
      }
      throw error;
    }
  }

  status() { return this.send<HedgeStatus>('status'); }
  preview() { return this.send<Ticket>('repair/preview', { pairId: PAIR }); }
  confirm(id: string) { return this.send<Execution>('repair/confirm', { ticketId: id, approve: true }); }
  async cancel(id: string) { await this.send('repair/cancel', { ticketId: id }); }
  async scenario(action: 'break' | 'reset') {
    if (this.mode !== 'paper') throw new PlumbError('MODE_MISMATCH', 'Open Judge Mode to use the scenario.');
    await this.send('scenario', { action });
  }
  register() { return this.send<HedgeStatus>('pair', { pairId: PAIR, ownsBothLegs: true }); }
  history() { return this.send<Execution[]>('history'); }
  portfolio() { return this.send<PortfolioPayload>('v2/portfolio'); }
  v3Risks() { return this.send<V3RiskPayload>('v3/risk'); }
  hedges() { return this.send<HedgeAssignment[]>('v2/hedges'); }
  registerHedge(input: {
    id: string; pairId: HedgeAssignment['pairId']; venue: string; targetRatio: string; toleranceQty: string;
    driftThresholdQty: string; reservedSpotQty: string; ownsBothLegs: true;
  }) { return this.send<HedgeAssignment>('v2/hedges', input); }
  events() { return this.send<RiskEvent[]>('v2/events'); }
  eventsCsv() {
    if (this.current !== 'demo' || !this.demoToken) return Promise.reject(new PlumbError('UNAUTHORIZED', 'Unlock the Demo session.', 401));
    return requestText('demo/v2/events.csv', this.demoToken);
  }
  previewV2(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number; maxSlippageBps: string;
    maxFeeBps: string; maxNotionalUsdt: string }) { return this.send<V2RepairPreview>('v2/repair/preview', input); }
  confirmV2(previewId: string) { return this.send<V2ExecutionRecord>('v2/repair/confirm', { previewId, approve: true }); }
  async transcribeVoice(pcm: Uint8Array, source: VoiceInputSource): Promise<TranscriptionResult> {
    const mode = this.current;
    const token = mode === 'paper' ? await this.ensurePaper() : this.demoToken;
    if (!token) throw new PlumbError('UNAUTHORIZED', 'Unlock the local Demo session.', 401);
    const response = await fetch(`./api/${mode}/voice/transcribe`, {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav',
        'X-PLUMB-Audio-Source': source, 'X-PLUMB-Audio-Consent': 'remote-transcription' },
      body: new Blob([Uint8Array.from(pcm16Wav(pcm)).buffer], { type: 'audio/wav' }),
    });
    if (!response.ok) {
      const issue = await response.json().catch(() => ({})) as { code?: string; message?: string };
      throw new PlumbError(issue.code ?? 'TRANSCRIPTION_ERROR', issue.message ?? 'Transcription unavailable.', response.status);
    }
    return response.json() as Promise<TranscriptionResult>;
  }
  executionV2(id: string) { return this.send<V2ExecutionRecord>('v2/execution/' + id); }
}

export function embeddedPaper(hosted = false): AppClient {
  const values = new Map<string, string>();
  const prefix = 'plumb-offline-v1:';
  let storage: Storage | null = null;
  try {
    storage = hosted ? window.sessionStorage : window.localStorage;
    storage.setItem(prefix + 'available', 'yes');
    storage.removeItem(prefix + 'available');
  } catch { storage = null; }
  const store: KeyValueStore = {
    get<T>(key: string): T | null {
      const value = storage ? storage.getItem(prefix + key) : values.get(key);
      return value ? JSON.parse(value) as T : null;
    },
    set<T>(key: string, value: T): void {
      const data = JSON.stringify(value);
      if (storage) storage.setItem(prefix + key, data);
      else values.set(key, data);
    },
  };
  const venue = new PaperVenue(store);
  // Pace delivery of successful local replies. The venue records the order immediately,
  // and the service still checks its evidence and a fresh snapshot before verification.
  async function paperReply<T>(work: Promise<T>, minimumMs: number): Promise<T> {
    const [result] = await Promise.all([work, new Promise<void>(resolve => setTimeout(resolve, minimumMs))]);
    return result;
  }
  const adapter = hosted ? {
    mode: venue.mode,
    read: () => venue.read(),
    submit: (qty: string, linkId: string) => paperReply(venue.submit(qty, linkId), 650),
    evidence: (linkId: string) => paperReply(venue.evidence(linkId), 1350),
  } : venue;
  const service = new RepairService(adapter, store, { tolerance: '0', cap: '5000', writable: true });
  const v2Assignments: HedgeAssignment[] = hosted ? [
    { id: 'paper-btc', pairId: HEDGE_DEFINITIONS['btc-spot-btcusdt-short'].id, environment: 'PAPER', venue: 'paper-simulator',
      accountId: 'browser-session', targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0' },
    { id: 'paper-eth', pairId: HEDGE_DEFINITIONS['eth-spot-ethusdt-short'].id, environment: 'PAPER', venue: 'paper-simulator',
      accountId: 'browser-session', targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.01', reservedSpotQty: '0' },
    { id: 'paper-sol', pairId: HEDGE_DEFINITIONS['sol-spot-solusdt-short'].id, environment: 'PAPER', venue: 'paper-simulator',
      accountId: 'browser-session', targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.1', reservedSpotQty: '1' },
  ] : [];
  const v2Venue = new EmbeddedV2Venue(store, v2Assignments);
  const v2Previews = new V2PreviewStore(store, 'embedded-v2-previews');
  const v2Executions = new Map<string, V2ExecutionService>();

  async function portfolio(): Promise<PortfolioPayload> {
    const reads = await v2Venue.readAssignedHedges(v2Assignments);
    const overview = portfolioOverview(v2Assignments.map((assignment, index) => ({
      assignment, observation: reads[index]!.observation,
    })));
    return { ...overview, instruments: Object.fromEntries(v2Assignments.map((assignment, index) =>
      [assignment.id, reads[index]!.instrument])) };
  }

  async function previewV2(input: { assignmentId: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT'; maxBookAgeMs: number;
    maxSlippageBps: string; maxFeeBps: string; maxNotionalUsdt: string }): Promise<V2RepairPreview> {
    const assignment = v2Assignments.find(value => value.id === input.assignmentId);
    if (!assignment) throw new PlumbError('NOT_FOUND', 'Paper hedge assignment not found.', 404);
    const bounds: ExecutionBounds = { maxBookAgeMs: input.maxBookAgeMs, maxSlippageBps: input.maxSlippageBps,
      maxFeeBps: input.maxFeeBps, maxNotionalUsdt: input.maxNotionalUsdt };
    const result = input.action === 'REDUCE_SHORT'
      ? await v2Venue.repairQuote(assignment, bounds, '5')
      : await v2Venue.spotRepairQuote(assignment, bounds, '5');
    const createdAt = Date.now();
    const preview = v2Previews.save({ id: crypto.randomUUID(), assignmentId: assignment.id, pairId: assignment.pairId,
      environment: assignment.environment, action: input.action, createdAt, expiresAt: createdAt + 20_000,
      observation: result.read.observation, risk: measureAssignedHedge(assignment, result.read.observation, [], createdAt),
      instrument: 'instrument' in result ? result.instrument : result.read.instrument, bounds, quote: result.quote });
    const execution = new V2ExecutionService(v2Venue, store, v2Previews, { writable: true, feeBps: '5',
      grant: { id: `paper-${preview.id}`, assignmentId: assignment.id, qty: preview.quote.qty, action: preview.action } });
    v2Executions.set(preview.id, execution);
    return preview;
  }

  return {
    mode: 'paper',
    portfolioMode: hosted,
    status: () => service.status(),
    preview: () => hosted ? paperReply(service.preview(PAIR), 420) : service.preview(PAIR),
    confirm: id => service.confirm(id),
    cancel: id => service.cancel(id),
    scenario: action => {
      const update = service.changePaper(() => venue.scenario(action));
      return hosted ? paperReply(update, 380) : update;
    },
    register: () => service.status(),
    history: async () => service.recentExecutions(),
    ...(hosted ? {
      portfolio,
      hedges: async () => structuredClone(v2Assignments),
      events: async () => [],
      previewV2,
      confirmV2: async (previewId: string) => {
        const execution = v2Executions.get(previewId);
        const preview = v2Previews.get(previewId);
        const assignment = preview && v2Assignments.find(value => value.id === preview.assignmentId);
        if (!execution || !assignment) throw new PlumbError('NOT_FOUND', 'Paper repair preview not found.', 404);
        return execution.confirm(previewId, assignment);
      },
      executionV2: async (id: string) => {
        const execution = v2Executions.get(id);
        if (!execution) throw new PlumbError('NOT_FOUND', 'Paper execution not found.', 404);
        return execution.reconcile(id);
      },
    } : {}),
  };
}
