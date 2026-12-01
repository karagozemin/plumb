import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { blankRisk, decimal, positive } from '../shared/hedge.ts';
import { PaperVenue } from '../shared/paper.ts';
import { RepairService } from '../shared/repair.ts';
import { definition, HedgeRegistryStore } from '../shared/registry.ts';
import type { HedgeAssignment, HedgePairId } from '../shared/registry.ts';
import { currentPortfolio, measureAssignedHedge, portfolioConnection, portfolioOverview } from '../shared/portfolio.ts';
import type { AuthenticatedHedgeRead, PortfolioPayload } from '../shared/portfolio.ts';
import { PAIR, PlumbError, unresolved } from '../shared/types.ts';
import type { Connection, Execution, HedgeStatus } from '../shared/types.ts';
import type { VenueAdapter } from '../shared/adapter.ts';
import type { KeyValueStore } from '../shared/adapter.ts';
import { BybitDemo, publicTicker } from './bybit.ts';
import { watchDemoAccount } from './bybit-stream.ts';
import { Storage } from './ledger.ts';
import { RiskEventJournal, deriveRiskEvent } from '../shared/events.ts';
import type { AccountExecutionEvidence } from '../shared/events.ts';
import type { HedgeObservation } from '../shared/portfolio.ts';
import { V2PreviewStore } from '../shared/v2-repair.ts';
import type { ExecutionBounds } from '../shared/liquidity.ts';
import { V2ExecutionService } from '../shared/v2-execution.ts';
import type { V2ExecutionVenue, V2ExecutionRecord } from '../shared/v2-execution.ts';
import { OkxDemo } from './okx.ts';
import { ConfiguredPcmTranscriber } from './transcription.ts';
import type { PcmTranscriber } from './transcription.ts';
import type { VoiceInputSource } from '../shared/voice.ts';
import { AuditChain, verifyAuditChain } from './audit-chain.ts';
import { configuredSentinel, sentinelRiskAlerts } from './sentinel.ts';
import { evaluateV3Risk, rankV3Risks } from '../shared/v3-risk.ts';
import type { V3RiskPayload, V3VenueRiskObservation } from '../shared/v3-risk.ts';
import type { V3HedgeRelationship } from '../shared/v3-registry.ts';

interface ApiOptions {
  dataDir: string;
  port: number;
  env: NodeJS.ProcessEnv;
  testVenue?: VenueAdapter;
  testV2Venues?: Record<string, PortfolioVenue>;
  testTranscriber?: PcmTranscriber;
}
type PaperSession = { service: RepairService; venue: PaperVenue };
type Body = Record<string, unknown>;
type Grant = { id: string; assignmentId: string; qty: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT' };
type PortfolioVenue = V2ExecutionVenue & {
  identity: string;
  readV3RiskObservation?(assignment: import('../shared/registry.ts').HedgeAssignment): Promise<V3VenueRiskObservation>;
  executionEvidence?(assignment: import('../shared/registry.ts').HedgeAssignment, startedAt: number,
    endedAt?: number): Promise<AccountExecutionEvidence[]>;
};
type V2Runtime = { venue: PortfolioVenue; execution: V2ExecutionService; feeBps: string };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = (value: string) => createHash('sha256').update(value).digest();

function json(res: ServerResponse, value: unknown, status = 200): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function csv(res: ServerResponse, value: string): void {
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment; filename="plumb-risk-events.csv"' });
  res.end(value);
}

function observationTime(value: HedgeObservation): number {
  return Math.max(value.spotObservedAt, value.shortObservedAt, value.priceObservedAt, value.instrumentObservedAt);
}

async function body(req: IncomingMessage, fields: string[]): Promise<Body> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new PlumbError('INVALID_REQUEST', 'Use a JSON request body.', 415);
  }
  let raw = '';
  let length = 0;
  for await (const chunk of req) {
    length += Buffer.byteLength(chunk as Buffer);
    if (length > 2_048) throw new PlumbError('INVALID_REQUEST', 'Request body is too large.', 413);
    raw += String(chunk);
  }
  let value: unknown;
  try { value = JSON.parse(raw); }
  catch { throw new PlumbError('INVALID_REQUEST', 'Request body is not valid JSON.', 400); }
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || fields.some(field => !Object.hasOwn(value, field))) {
    throw new PlumbError('INVALID_REQUEST', 'Request parameters are invalid.', 400);
  }
  return value as Body;
}

async function audioBody(req: IncomingMessage): Promise<Uint8Array> {
  if (req.headers['content-type']?.split(';')[0] !== 'audio/wav') {
    throw new PlumbError('INVALID_AUDIO', 'Use audio/wav for transcription.', 415);
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    const value = Buffer.from(chunk as Buffer);
    length += value.byteLength;
    if (length > 1_000_000) throw new PlumbError('INVALID_AUDIO', 'Audio exceeds the one-megabyte limit.', 413);
    chunks.push(value);
  }
  if (length < 46) throw new PlumbError('INVALID_AUDIO', 'Audio is empty.', 400);
  return new Uint8Array(Buffer.concat(chunks));
}

function requiredId(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new PlumbError('INVALID_REQUEST', 'Invalid ticket identity.', 400);
  return value;
}

function v2Grant(value: string | undefined, name: string): Grant | undefined {
  if (!value) return undefined;
  const [id, assignmentId, action, qty, ...extra] = value.split(':');
  if (!id || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || !assignmentId ||
      (action !== 'REDUCE_SHORT' && action !== 'REDUCE_SPOT') || !qty || extra.length) {
    throw new Error(`${name} requires id:assignment:REDUCE_SHORT|REDUCE_SPOT:qty.`);
  }
  return { id, assignmentId, action, qty: positive(qty) };
}

function isUnresolvedV2(record: V2ExecutionRecord | null | undefined): boolean {
  return !!record && ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'].includes(record.state);
}

function v3Relationship(assignment: import('../shared/registry.ts').HedgeAssignment,
  accountId: string, read: import('../shared/portfolio.ts').AuthenticatedHedgeRead): V3HedgeRelationship {
  const pair = definition(assignment.pairId);
  const environment = 'AUTHENTICATED_DEMO' as const;
  return {
    id: assignment.id,
    spot: { kind: 'SPOT', venue: assignment.venue, accountId, environment,
      instrumentId: pair.spotSymbol, asset: pair.asset, quote: 'USDT', walletId: 'unified', allocationId: assignment.id },
    short: { kind: 'LINEAR_PERPETUAL_SHORT', venue: assignment.venue, accountId, environment,
      instrumentId: pair.shortSymbol, asset: pair.asset, quote: 'USDT', positionId: 'net', positionMode: 'ONE_WAY',
      basePerContract: read.contract?.basePerContract ?? '1',
      baseQuantityStep: read.contract?.baseQuantityStep ?? read.instrument.step },
    targetRatio: assignment.targetRatio, toleranceBase: assignment.toleranceQty, maxTimestampSkewMs: 10_000,
  };
}

export function createApi({ dataDir, port, env, testVenue, testV2Venues, testTranscriber }: ApiOptions) {
  const cap = positive(env.MAX_REPAIR_NOTIONAL_USDT || '5000');
  const tolerance = decimal(env.HEDGE_TOLERANCE_BTC || '0');
  let demoGrant: { id: string; spot: string; short: string } | undefined;
  if (env.PLUMB_DEMO_REPAIR_GRANT) {
    const [id, spot, short, ...rest] = env.PLUMB_DEMO_REPAIR_GRANT.split(':');
    if (!id || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || !spot || !short || rest.length) {
      throw new Error('PLUMB_DEMO_REPAIR_GRANT requires id:spot-btc:short-btc.');
    }
    demoGrant = { id, spot: decimal(spot), short: positive(short) };
  }
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...hosts].map(host => 'http://' + host));
  if (env.ALLOWED_ORIGIN) {
    const origin = new URL(env.ALLOWED_ORIGIN);
    if (origin.origin !== env.ALLOWED_ORIGIN || !['http:', 'https:'].includes(origin.protocol)) {
      throw new Error('ALLOWED_ORIGIN must be an exact HTTP(S) origin.');
    }
    origins.add(origin.origin);
  }

  const paperStorage = new Storage(join(dataDir, 'paper.sqlite'));
  const demoStorage = new Storage(join(dataDir, 'demo.sqlite'));
  const accessToken = env.PLUMB_DEMO_ACCESS_TOKEN || '';
  const token = accessToken.length >= 32 ? hash(accessToken) : null;
  const demoConfig = demoStorage.scope('demo-config');
  const key = env.BYBIT_DEMO_API_KEY;
  const secret = env.BYBIT_DEMO_API_SECRET;
  const venue = testVenue ?? (key && secret && token ? new BybitDemo(key, secret) : null);
  let demo: RepairService | null = null;
  const v2Store = demoStorage.scope('v2-platform');
  const demoRegistry = new HedgeRegistryStore(v2Store);
  const demoEvents = new RiskEventJournal(v2Store);
  const demoAudit = new AuditChain(v2Store);
  const sentinel = configuredSentinel(env, v2Store);
  const transcriber = testTranscriber ?? new ConfiguredPcmTranscriber(env);
  const demoPortfolioStore: KeyValueStore = v2Store;
  const demoPreviews = new V2PreviewStore(v2Store);
  const v2Runtimes = new Map<string, V2Runtime>();
  const registrableVenues = new Map<string, string>();
  let demoReason = 'Configure a Demo Trading key, secret and separate local unlock code.';
  if (venue) {
    const identity = venue instanceof BybitDemo ? venue.identity : 'fixture';
    const binding = demoConfig.get<string>('binding');
    const previous = binding ? demoStorage.scope(binding) : null;
    const journal = previous?.get<{ latest: string | null; records: Record<string, Execution> }>('journal');
    const pending = journal?.latest ? journal.records[journal.latest] ?? null : null;
    if (binding && binding !== identity && unresolved(pending)) {
      demoReason = 'Restore the previous Demo credentials to reconcile an unresolved order.';
    } else {
      const demoStore = demoStorage.scope(identity);
      if (binding !== identity) {
        demoStore.set('registered', false);
        demoConfig.set('binding', identity);
      }
      demo = new RepairService(venue, demoStore, { tolerance, cap, writable: env.BYBIT_DEMO_WRITES_ENABLED === 'true', demoGrant });
    }
  }
  if (testVenue && !(venue instanceof BybitDemo)) registrableVenues.set('fixture-demo', 'fixture');

  // One-time compatibility migration from the pre-2.0 account-scoped registry.
  if (venue instanceof BybitDemo && demoRegistry.list().length === 0) {
    for (const assignment of new HedgeRegistryStore(demoStorage.scope(venue.identity)).list()) {
      demoRegistry.register(assignment);
    }
  }

  const okxKey = env.OKX_DEMO_API_KEY;
  const okxSecret = env.OKX_DEMO_API_SECRET;
  const okxPassphrase = env.OKX_DEMO_API_PASSPHRASE;
  const okx = okxKey && okxSecret && okxPassphrase && token ? new OkxDemo(okxKey, okxSecret, okxPassphrase) : null;
  function activateV2(venueId: string, adapter: PortfolioVenue, writable: boolean, feeBps: string,
    grant: Grant | undefined): void {
    const bindingKey = `v2-binding:${venueId}`;
    const previousIdentity = demoConfig.get<string>(bindingKey);
    if (previousIdentity && previousIdentity !== adapter.identity) {
      const priorStore = demoStorage.scope(`v2-exec:${venueId}:${previousIdentity}`);
      const journal = priorStore.get<{ latest: string | null; records: Record<string, V2ExecutionRecord> }>('v2-execution-journal');
      const pending = journal?.latest ? journal.records[journal.latest] : null;
      if (isUnresolvedV2(pending)) return;
    }
    demoConfig.set(bindingKey, adapter.identity);
    const executionStore = demoStorage.scope(`v2-exec:${venueId}:${adapter.identity}`);
    v2Runtimes.set(venueId, { venue: adapter, feeBps,
      execution: new V2ExecutionService(adapter, executionStore, demoPreviews, { writable, feeBps, grant }) });
    registrableVenues.set(venueId, adapter.identity);
  }

  if (venue instanceof BybitDemo) activateV2('bybit-demo', venue,
    env.BYBIT_DEMO_WRITES_ENABLED === 'true', env.BYBIT_TAKER_FEE_BPS || '5.5',
    v2Grant(env.PLUMB_V2_DEMO_GRANT, 'PLUMB_V2_DEMO_GRANT'));
  if (okx) activateV2('okx-demo', okx,
    env.OKX_DEMO_WRITES_ENABLED === 'true', env.OKX_TAKER_FEE_BPS || '5',
    v2Grant(env.PLUMB_OKX_V2_DEMO_GRANT, 'PLUMB_OKX_V2_DEMO_GRANT'));
  for (const [venueId, adapter] of Object.entries(testV2Venues ?? {})) {
    activateV2(venueId, adapter, false, '5', undefined);
  }
  function auditExecution(execution: V2ExecutionRecord): void {
    demoAudit.appendOnce('ORDER_SUBMISSION', `submission:${execution.id}`, {
      executionId: execution.id, assignmentId: execution.assignment.id, action: execution.preview.action,
      approvedQty: execution.preview.quote.qty, clientOrderId: execution.linkId,
    }, execution.startedAt);
    demoAudit.appendOnce('EXCHANGE_RESPONSE', `execution:${execution.id}:${execution.state}`, {
      executionId: execution.id, clientOrderId: execution.linkId, venueOrderId: execution.orderId,
      state: execution.state, filledQty: execution.filledQty, exchangeStatus: execution.exchangeStatus,
    }, execution.updatedAt);
    if (execution.fills.length) demoAudit.appendOnce('FILL_RECONCILIATION', `fills:${execution.id}:${execution.state}`, {
      executionId: execution.id, state: execution.state, cumulativeQty: execution.filledQty,
      fills: execution.fills.map(fill => ({ id: fill.id, qty: fill.qty, price: fill.price, at: fill.at,
        fee: fill.fee, feeCurrency: fill.feeCurrency })),
    }, execution.updatedAt);
    if (execution.after) demoAudit.appendOnce('FINAL_ACCOUNT_OBSERVATION', `account:${execution.id}:${execution.state}`, {
      executionId: execution.id, observation: execution.after, risk: execution.afterRisk,
    }, execution.updatedAt);
  }
  for (const event of demoEvents.list()) {
    demoAudit.appendOnce(event.type === 'BASELINE' ? 'RISK_OBSERVATION' : 'DRIFT_EVIDENCE', event.id,
      { assignmentId: event.assignmentId, type: event.type, cause: event.cause, occurredAt: event.occurredAt,
        evidenceIds: event.evidenceIds, afterRisk: event.afterRisk }, event.recordedAt);
  }
  for (const runtime of v2Runtimes.values()) {
    for (const execution of runtime.execution.list()) auditExecution(execution);
  }
  const stopDemoStream = demo && venue instanceof BybitDemo && key && secret && env.BYBIT_DEMO_WS === 'true'
    ? watchDemoAccount(key, secret, () => demo?.venueChanged())
    : undefined;
  const paperOptions = { tolerance: '0', cap: '5000', writable: true };
  const paper = new Map<string, PaperSession>();
  let lastIssuedAt = 0;
  function paperSession(id: string): PaperSession {
    const existing = paper.get(id);
    if (existing) return existing;
    const store = paperStorage.scope(id);
    if (store.get('session') !== true) throw new PlumbError('UNAUTHORIZED', 'Open a new Judge Mode session.', 401);
    const venue = new PaperVenue(store, Date.now, env.PAPER_PUBLIC_PRICE === 'true' ? publicTicker : undefined);
    const session = { venue, service: new RepairService(venue, store, paperOptions) };
    // Retain the instance for the lifetime of the process to preserve per-session serialization.
    paper.set(id, session);
    return session;
  }

  function unavailable(): HedgeStatus {
    return {
      mode: 'demo', configured: false, canWrite: false, registered: false, connection: 'CONNECTING',
      risk: blankRisk(), snapshot: null, snapshotAgeMs: null, reason: demoReason, repairBlock: demoReason,
      incident: null, stable: false, execution: null, preview: null, tolerance, cap, serverTime: Date.now(),
    };
  }

  type PortfolioEntry = { assignment: HedgeAssignment; read?: AuthenticatedHedgeRead;
    failure?: { connection: Connection; reason: string } };
  let pendingPortfolio: Promise<void> | null = null;
  let lastPortfolio: { key: string; value: PortfolioPayload } | null = null;

  async function readPortfolio(assignments: HedgeAssignment[]): Promise<PortfolioPayload> {
    const grouped = new Map<string, HedgeAssignment[]>();
    for (const assignment of assignments) {
      const group = grouped.get(assignment.venue);
      if (group) group.push(assignment);
      else grouped.set(assignment.venue, [assignment]);
    }
    const entries = (await Promise.all([...grouped].map(async ([venueId, group]): Promise<PortfolioEntry[]> => {
      const runtime = v2Runtimes.get(venueId);
      if (!runtime) return group.map(assignment => ({ assignment, failure: {
        connection: 'OFFLINE', reason: `${venueId} is not configured for this local session.`,
      } }));
      try {
        const reads = await runtime.venue.readAssignedHedges(group);
        if (reads.length !== group.length || reads.some(({ observation }, index) =>
          observation.assignmentId !== group[index]!.id || observation.environment !== group[index]!.environment)) {
          throw new PlumbError('INCOMPLETE_DATA', 'A venue returned incomplete or mismatched portfolio data.', 502);
        }
        return group.map((assignment, index) => ({ assignment, read: reads[index]! }));
      } catch (error) {
        const code = error instanceof PlumbError ? error.code : '';
        const connection = code === 'AUTH_ERROR' ? 'AUTH_ERROR' : code === 'STALE_DATA' ? 'STALE' :
          code === 'UNSUPPORTED_ACCOUNT' ? 'FRESH' : 'OFFLINE';
        const reason = error instanceof PlumbError ? error.message : 'The venue could not be reached.';
        return group.map(assignment => ({ assignment, failure: { connection, reason } }));
      }
    }))).flat();
    const now = Date.now();
    const overview = portfolioOverview(entries.map(({ assignment, read, failure }) => ({
      assignment, observation: read?.observation ?? null, ...(failure && { failure }),
    })), undefined, now);

    const previous = demoPortfolioStore.get<Record<string, HedgeObservation>>('portfolio-observations-v2') ?? {};
    const recorded = new Set(demoEvents.list().map(event => event.id));
    const next: Record<string, HedgeObservation> = {};
    const ready = new Set(overview.items.filter(item => item.freshUntil !== null).map(item => item.assignmentId));
    for (const { assignment, read } of entries) {
      const before = previous[assignment.id] ?? null;
      if (before) next[assignment.id] = before;
      const observation = read?.observation;
      if (!observation) continue;
      let evidence: AccountExecutionEvidence[] = [];
      if (ready.has(assignment.id) && before &&
          (before.spotQty !== observation.spotQty || before.shortQty !== observation.shortQty)) {
        const connector = v2Runtimes.get(assignment.venue)?.venue;
        if (connector?.executionEvidence) {
          evidence = await connector.executionEvidence(assignment, Math.max(0, observationTime(before) - 5_000))
            .catch(() => []);
        }
      }
      const event = deriveRiskEvent({
        id: `${assignment.id}:${observationTime(observation)}`, assignment, before, after: observation,
        evidence, now, correlationWindowMs: 30_000,
      });
      if (event && !recorded.has(event.id)) {
        demoEvents.append(event);
        demoAudit.appendOnce(event.type === 'BASELINE' ? 'RISK_OBSERVATION' : 'DRIFT_EVIDENCE', event.id,
          { assignmentId: event.assignmentId, type: event.type, cause: event.cause, occurredAt: event.occurredAt,
            evidenceIds: event.evidenceIds, afterRisk: event.afterRisk }, event.recordedAt);
        recorded.add(event.id);
        if (sentinel && event.type !== 'BASELINE') {
          const alertType = event.type === 'STALE' || event.type === 'DISCONNECTED' ? 'ACCOUNT_STALE' : 'HEDGE_DRIFT';
          void sentinel.notify({ id: event.id, type: alertType, relationshipId: event.assignmentId,
            title: alertType === 'ACCOUNT_STALE' ? 'PLUMB account data warning' : 'PLUMB hedge drift',
            summary: event.explanation, observedAt: event.recordedAt,
            exposureQuote: event.afterRisk.netUsdt ?? undefined, evidenceIds: event.evidenceIds }).catch(() => undefined);
        }
      }
      if (ready.has(assignment.id)) next[assignment.id] = observation;
    }
    demoPortfolioStore.set('portfolio-observations-v2', next);
    return { ...overview,
      venues: Object.fromEntries([...v2Runtimes.keys()].map(venue => [venue,
        portfolioConnection(overview.items.filter(item => item.venue === venue))])),
      instruments: Object.fromEntries(entries.flatMap(({ assignment, read }) =>
        read && ready.has(assignment.id) ? [[assignment.id, read.instrument]] : [])),
    };
  }

  async function demoPortfolio(): Promise<PortfolioPayload> {
    const assignments = demoRegistry.list();
    const key = JSON.stringify(assignments);
    const now = Date.now();
    if (lastPortfolio?.key === key && now - lastPortfolio.value.generatedAt < 2_000) {
      return currentPortfolio(lastPortfolio.value, now);
    }
    if (pendingPortfolio) {
      await pendingPortfolio;
      if (lastPortfolio?.key === key) return currentPortfolio(lastPortfolio.value, Date.now());
      return demoPortfolio();
    }
    pendingPortfolio = readPortfolio(assignments).then(value => { lastPortfolio = { key, value }; })
      .finally(() => { pendingPortfolio = null; });
    await pendingPortfolio;
    return currentPortfolio(lastPortfolio!.value, Date.now());
  }

  function portfolioOnlyStatus(portfolio: PortfolioPayload): HedgeStatus {
    const connection = portfolioConnection(portfolio.items);
    const registered = portfolio.items.length > 0;
    return {
      mode: 'demo', configured: true, canWrite: false, registered, connection, portfolioConnection: connection,
      risk: blankRisk(), snapshot: null, snapshotAgeMs: null,
      reason: registered ? null : 'Register a Demo hedge assignment to start monitoring.',
      incident: null, stable: connection === 'FRESH', execution: null, preview: null, tolerance, cap, serverTime: Date.now(),
      repairBlock: null,
    };
  }

  // The service will only read in the background when a durable execution requires reconciliation.
  const timer = setInterval(() => {
    if (demo && unresolved(demo.peek().execution)) void demo.status().catch(() => undefined);
    for (const runtime of v2Runtimes.values()) {
      const latestV2 = runtime.execution.latest();
      if (isUnresolvedV2(latestV2)) void runtime.execution.reconcile(latestV2!.id).catch(() => undefined);
    }
  }, 1_250).unref();

  function acceptedHost(req: IncomingMessage): boolean {
    return typeof req.headers.host === 'string' && hosts.has(req.headers.host);
  }

  async function handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    try {
      const origin = req.headers.origin;
      if (origin && !origins.has(origin)) throw new PlumbError('FORBIDDEN_ORIGIN', 'Origin is not allowed.', 403);
      if (req.headers['sec-fetch-site'] === 'cross-site' && (!origin || !origins.has(origin))) {
        throw new PlumbError('FORBIDDEN_ORIGIN', 'Cross-site requests are blocked.', 403);
      }
      if (origin && origins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        if (!origin) throw new PlumbError('FORBIDDEN_ORIGIN', 'Origin is required.', 403);
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type' });
        res.end();
        return;
      }
      if (req.method === 'POST' && !origin) throw new PlumbError('FORBIDDEN_ORIGIN', 'An authorized origin is required.', 403);
      if (path === '/api/modes' && req.method === 'GET') {
        return json(res, { demoConfigured: demo !== null || v2Runtimes.size > 0,
          demoReason: demo || v2Runtimes.size ? null : demoReason,
          demoVenues: [...v2Runtimes.keys()],
          transcription: { available: transcriber.available, provider: transcriber.provider } });
      }
      if (path === '/api/paper/session' && req.method === 'POST') {
        await body(req, []);
        if (Date.now() - lastIssuedAt < 150) throw new PlumbError('RATE_LIMIT', 'Wait briefly and open Judge Mode again.', 429);
        lastIssuedAt = Date.now();
        const id = randomUUID();
        paperStorage.scope(id).set('session', true);
        return json(res, { id }, 201);
      }

      const match = /^\/api\/(paper|demo)(\/.*)$/.exec(path);
      if (!match) throw new PlumbError('NOT_FOUND', 'Route not found.', 404);
      const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
      let selected: RepairService | null = null;
      let paperVenue: PaperVenue | null = null;
      if (match[1] === 'paper') {
        if (!ID.test(bearer)) throw new PlumbError('UNAUTHORIZED', 'Open a Judge Mode session.', 401);
        const session = paperSession(bearer);
        selected = session.service;
        paperVenue = session.venue;
      } else {
        if (!demo && v2Runtimes.size === 0 && match[2] === '/status' && req.method === 'GET') return json(res, unavailable());
        if (!token || !bearer || !timingSafeEqual(hash(bearer), token)) {
          throw new PlumbError('UNAUTHORIZED', 'Unlock the local Demo session.', 401);
        }
        if (!demo && match[2] !== '/status' && !match[2]!.startsWith('/v2/') && !match[2]!.startsWith('/v3/')) {
          throw new PlumbError('DEMO_UNAVAILABLE', demoReason, 503);
        }
        selected = demo;
      }
      const route = match[2];
      if (req.method === 'GET') {
        if (route === '/v2/hedges' && !paperVenue) return json(res, demoRegistry.list());
        if (route === '/v2/events' && !paperVenue) return json(res, demoEvents.list());
        if (route === '/v2/events.csv' && !paperVenue) return csv(res, demoEvents.exportCsv());
        if (route === '/v3/audit' && !paperVenue) {
          const entries = demoAudit.list();
          return json(res, { verification: verifyAuditChain(entries), entries });
        }
        if (route === '/v3/risk' && !paperVenue) {
          const assignments = demoRegistry.list();
          const unavailable: V3RiskPayload['unavailable'] = [];
          const reports = (await Promise.all(assignments.map(async assignment => {
            const runtime = v2Runtimes.get(assignment.venue);
            if (!runtime?.venue.readV3RiskObservation) {
              unavailable.push({ assignmentId: assignment.id, reason: `${assignment.venue} has no verified V3 risk adapter.` });
              return null;
            }
            try {
              const [reads, market] = await Promise.all([
                runtime.venue.readAssignedHedges([assignment]), runtime.venue.readV3RiskObservation(assignment),
              ]);
              const read = reads[0];
              if (!read) throw new PlumbError('INCOMPLETE_DATA', 'The venue returned no assigned hedge observation.', 502);
              const relationship = v3Relationship(assignment, runtime.venue.identity, read);
              return evaluateV3Risk({ relationship, spotQty: read.observation.spotQty, shortQty: read.observation.shortQty,
                spotObservedAt: read.observation.spotObservedAt, shortObservedAt: read.observation.shortObservedAt,
                ...market }, { now: Date.now(), maxAgeMs: 10_000, shockPcts: ['-5', '5'] });
            } catch (error) {
              unavailable.push({ assignmentId: assignment.id,
                reason: error instanceof Error ? error.message : 'Advanced risk observation is unavailable.' });
              return null;
            }
          }))).filter(report => report !== null);
          const ranked = rankV3Risks(reports);
          for (const report of ranked) {
            const rawEvidenceId = `v3-risk:${report.relationshipId}:${report.observedAt}`;
            const evidenceId = rawEvidenceId.length <= 120 ? rawEvidenceId :
              `v3-risk:${createHash('sha256').update(rawEvidenceId).digest('hex')}`;
            demoAudit.appendOnce('RISK_OBSERVATION', evidenceId, report, report.observedAt);
          }
          if (sentinel) {
            for (const report of ranked) for (const alert of sentinelRiskAlerts(report, {
              minAbsoluteFundingBps: env.PLUMB_SENTINEL_MIN_FUNDING_BPS || '1',
              maxLiquidationDistancePct: env.PLUMB_SENTINEL_MAX_LIQUIDATION_DISTANCE_PCT || '10',
            })) void sentinel.notify(alert).catch(() => undefined);
          }
          return json(res, { generatedAt: Date.now(), reports: ranked, unavailable } satisfies V3RiskPayload);
        }
        if (route === '/v2/executions' && !paperVenue) {
          return json(res, [...v2Runtimes.values()].flatMap(runtime => runtime.execution.list())
            .sort((a, b) => b.startedAt - a.startedAt));
        }
        if (route?.startsWith('/v2/execution/') && !paperVenue) {
          const id = requiredId(route.slice('/v2/execution/'.length));
          const runtime = [...v2Runtimes.values()].find(candidate => candidate.execution.get(id));
          const record = runtime?.execution.get(id);
          if (!record) throw new PlumbError('NOT_FOUND', 'V2 execution not found.', 404);
          const current = isUnresolvedV2(record) ? await runtime!.execution.reconcile(id) : record;
          auditExecution(current);
          return json(res, current);
        }
        if (route?.startsWith('/v2/repair/preview/') && !paperVenue) {
          const preview = demoPreviews.get(requiredId(route.slice('/v2/repair/preview/'.length)));
          if (!preview) throw new PlumbError('NOT_FOUND', 'V2 repair preview not found.', 404);
          return json(res, preview);
        }
        if (route === '/v2/portfolio' && !paperVenue) return json(res, await demoPortfolio());
        if (route === '/status' || route === '/hedge') {
          if (paperVenue) return json(res, await selected!.status());
          const [legacy, portfolio] = await Promise.all([selected?.status(), demoPortfolio()]);
          return json(res, legacy ? { ...legacy, portfolioConnection: portfolioConnection(portfolio.items) } :
            portfolioOnlyStatus(portfolio));
        }
        if (route === '/history') return json(res, selected!.recentExecutions());
        if (route?.startsWith('/execution/')) {
          await selected!.status();
          const record = selected!.execution(requiredId(route.slice('/execution/'.length)));
          if (record) return json(res, record);
        }
      }
      if (req.method === 'POST') {
        if (route === '/voice/transcribe') {
          const source = req.headers['x-plumb-audio-source'];
          const supported: VoiceInputSource[] = ['G2_MIC', 'SIMULATOR_MIC', 'EVEN_HUB_AUDIO_UNVERIFIED', 'BROWSER_MIC'];
          if (typeof source !== 'string' || !supported.includes(source as VoiceInputSource)) {
            throw new PlumbError('INVALID_AUDIO_SOURCE', 'The audio input source must be identified.', 400);
          }
          const consent = req.headers['x-plumb-audio-consent'] === 'remote-transcription';
          return json(res, await transcriber.transcribe(await audioBody(req), source as VoiceInputSource, consent));
        }
        if (route === '/v2/repair/confirm' && !paperVenue) {
          const request = await body(req, ['previewId', 'approve']);
          if (request.approve !== true || typeof request.previewId !== 'string') {
            throw new PlumbError('APPROVAL_REQUIRED', 'Explicit approval of one V2 preview is required.', 400);
          }
          const preview = demoPreviews.get(requiredId(request.previewId));
          if (!preview) throw new PlumbError('NOT_FOUND', 'V2 repair preview not found.', 404);
          const assignment = demoRegistry.get(preview.assignmentId);
          if (!assignment) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          const runtime = v2Runtimes.get(assignment.venue);
          if (!runtime) throw new PlumbError('EXECUTION_UNAVAILABLE', `${assignment.venue} execution is unavailable.`, 503);
          demoAudit.appendOnce('AUTHORIZATION', `authorization:${preview.id}`, {
            previewId: preview.id, assignmentId: assignment.id, action: preview.action, qty: preview.quote.qty,
            approvalClaim: 'CLIENT_EXPLICIT_APPROVE_TRUE',
          });
          const execution = await runtime.execution.confirm(preview.id, assignment);
          auditExecution(execution);
          if (sentinel && ['VERIFIED', 'RESIDUAL_EXPOSURE', 'REJECTED', 'CANCELLED'].includes(execution.state)) {
            void sentinel.notify({ id: `receipt:${execution.id}`, type: 'EXECUTION_RECEIPT',
              relationshipId: execution.assignment.id, title: 'PLUMB execution receipt',
              summary: `${execution.state.replaceAll('_', ' ')} · ${execution.filledQty} filled. ${execution.note}`,
              observedAt: execution.updatedAt, evidenceIds: execution.fills.map(fill => fill.id) }).catch(() => undefined);
          }
          return json(res, execution, 202);
        }
        if (route === '/v2/repair/preview' && !paperVenue) {
          const request = await body(req, ['assignmentId', 'action', 'maxBookAgeMs', 'maxSlippageBps', 'maxFeeBps', 'maxNotionalUsdt']);
          if (typeof request.assignmentId !== 'string' || !['REDUCE_SHORT', 'REDUCE_SPOT'].includes(String(request.action)) ||
              !Number.isSafeInteger(request.maxBookAgeMs) ||
              (request.maxBookAgeMs as number) < 100 || (request.maxBookAgeMs as number) > 5_000 ||
              typeof request.maxSlippageBps !== 'string' || typeof request.maxFeeBps !== 'string' ||
              typeof request.maxNotionalUsdt !== 'string') {
            throw new PlumbError('INVALID_BOUND', 'Provide an assignment and exact execution bounds.', 400);
          }
          const assignment = demoRegistry.get(request.assignmentId);
          if (!assignment) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          const runtime = v2Runtimes.get(assignment.venue);
          if (!runtime) throw new PlumbError('PORTFOLIO_UNAVAILABLE', `${assignment.venue} is not configured.`, 503);
          const bounds: ExecutionBounds = {
            maxBookAgeMs: request.maxBookAgeMs as number,
            maxSlippageBps: request.maxSlippageBps,
            maxFeeBps: request.maxFeeBps,
            maxNotionalUsdt: request.maxNotionalUsdt,
          };
          const action = request.action as 'REDUCE_SHORT' | 'REDUCE_SPOT';
          const result = action === 'REDUCE_SHORT'
            ? await runtime.venue.repairQuote(assignment, bounds, runtime.feeBps)
            : await runtime.venue.spotRepairQuote(assignment, bounds, runtime.feeBps);
          const { read, quote } = result;
          const createdAt = Date.now();
          const risk = measureAssignedHedge(assignment, read.observation, [], createdAt);
          if (risk.connection !== 'FRESH') throw new PlumbError('STALE_DATA', 'Fresh assigned hedge data is required.');
          if (risk.state !== (action === 'REDUCE_SHORT' ? 'SHORT_EXCESS' : 'SPOT_EXCESS')) {
            throw new PlumbError('NO_REPAIR', 'This action cannot repair the observed hedge.');
          }
          const preview = demoPreviews.save({
            id: randomUUID(), assignmentId: assignment.id, pairId: assignment.pairId,
            environment: assignment.environment, action, createdAt, expiresAt: createdAt + 20_000,
            observation: read.observation,
            risk,
            instrument: 'instrument' in result ? result.instrument : read.instrument, bounds, quote,
          });
          demoAudit.appendOnce('REPAIR_PREVIEW', `preview:${preview.id}`, {
            previewId: preview.id, assignmentId: preview.assignmentId, action: preview.action,
            expiresAt: preview.expiresAt, bounds: preview.bounds, quote: preview.quote,
          }, preview.createdAt);
          return json(res, preview, 201);
        }
        if (route === '/v2/hedges' && !paperVenue) {
          const request = await body(req, ['id', 'pairId', 'venue', 'targetRatio', 'toleranceQty', 'driftThresholdQty', 'reservedSpotQty', 'ownsBothLegs']);
          if (request.ownsBothLegs !== true || typeof request.id !== 'string' || typeof request.pairId !== 'string' ||
              typeof request.venue !== 'string' ||
              typeof request.targetRatio !== 'string' || typeof request.toleranceQty !== 'string' ||
              typeof request.driftThresholdQty !== 'string' || typeof request.reservedSpotQty !== 'string') {
            throw new PlumbError('INVALID_ASSIGNMENT', 'Confirm ownership and provide exact string quantities.', 400);
          }
          const identity = registrableVenues.get(request.venue);
          if (!identity) throw new PlumbError('DEMO_UNAVAILABLE', 'The selected Demo venue is not configured.', 503);
          const registered = demoRegistry.register({
            id: request.id, pairId: request.pairId as HedgePairId, environment: 'AUTHENTICATED_DEMO',
            venue: request.venue, accountId: identity,
            targetRatio: request.targetRatio, toleranceQty: request.toleranceQty,
            driftThresholdQty: request.driftThresholdQty, reservedSpotQty: request.reservedSpotQty,
          });
          return json(res, registered, 201);
        }
        if (route === '/v2/hedges/remove' && !paperVenue) {
          const request = await body(req, ['id']);
          if (typeof request.id !== 'string') throw new PlumbError('INVALID_ASSIGNMENT', 'Assignment ID is required.', 400);
          const active = [...v2Runtimes.values()].flatMap(runtime => runtime.execution.list())
            .find(record => record.assignment.id === request.id && isUnresolvedV2(record));
          if (active) throw new PlumbError('EXECUTION_LOCKED', 'Resolve the assignment execution before removing it.');
          if (!demoRegistry.remove(request.id)) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          return json(res, { removed: true });
        }
        if (route === '/pair' && !paperVenue) {
          const request = await body(req, ['pairId', 'ownsBothLegs']);
          if (request.pairId !== PAIR || request.ownsBothLegs !== true) {
            throw new PlumbError('INVALID_PAIR', 'Confirm ownership and assignment of both hedge legs.', 400);
          }
          await selected!.register();
          return json(res, selected!.peek());
        }
        if (route === '/repair/preview') {
          const request = await body(req, ['pairId']);
          if (request.pairId !== PAIR) throw new PlumbError('INVALID_PAIR', 'This hedge pair is unsupported.', 400);
          return json(res, await selected!.preview(PAIR), 201);
        }
        if (route === '/repair/confirm') {
          const request = await body(req, ['ticketId', 'approve']);
          if (request.approve !== true) throw new PlumbError('APPROVAL_REQUIRED', 'Explicit approval is required.', 400);
          return json(res, await selected!.confirm(requiredId(request.ticketId)), 202);
        }
        if (route === '/repair/cancel') {
          const request = await body(req, ['ticketId']);
          await selected!.cancel(requiredId(request.ticketId));
          return json(res, { cancelled: true });
        }
        if (route === '/scenario' && paperVenue) {
          const request = await body(req, ['action']);
          const action = request.action;
          if (action !== 'break' && action !== 'reset') throw new PlumbError('INVALID_REQUEST', 'Unknown scenario.', 400);
          const isolated = paperVenue;
          await selected!.changePaper(() => isolated.scenario(action));
          return json(res, selected!.peek());
        }
      }
      throw new PlumbError('NOT_FOUND', 'Route not found.', 404);
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof PlumbError) json(res, { code: error.code, message: error.message }, error.status);
      else json(res, { code: 'INTERNAL', message: 'Local storage or service is unavailable.' }, 500);
    }
  }

  return { acceptedHost, handle, close() { clearInterval(timer); stopDemoStream?.(); paperStorage.close(); demoStorage.close(); } };
}
