import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { blankRisk, decimal, positive } from '../shared/hedge.ts';
import { PaperVenue } from '../shared/paper.ts';
import { RepairService } from '../shared/repair.ts';
import { HedgeRegistryStore } from '../shared/registry.ts';
import type { HedgePairId } from '../shared/registry.ts';
import { measureAssignedHedge, portfolioOverview } from '../shared/portfolio.ts';
import type { PortfolioPayload } from '../shared/portfolio.ts';
import { PAIR, PlumbError, unresolved } from '../shared/types.ts';
import type { Execution, HedgeStatus } from '../shared/types.ts';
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

interface ApiOptions {
  dataDir: string;
  port: number;
  env: NodeJS.ProcessEnv;
  testVenue?: VenueAdapter;
}
type PaperSession = { service: RepairService; venue: PaperVenue };
type Body = Record<string, unknown>;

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

function requiredId(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new PlumbError('INVALID_REQUEST', 'Invalid ticket identity.', 400);
  return value;
}

export function createApi({ dataDir, port, env, testVenue }: ApiOptions) {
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
  let demoRegistry: HedgeRegistryStore | null = null;
  let demoEvents: RiskEventJournal | null = null;
  let demoPortfolioStore: KeyValueStore | null = null;
  let demoPreviews: V2PreviewStore | null = null;
  let demoV2Execution: V2ExecutionService | null = null;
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
      demoRegistry = new HedgeRegistryStore(demoStore);
      demoEvents = new RiskEventJournal(demoStore);
      demoPortfolioStore = demoStore;
      demoPreviews = new V2PreviewStore(demoStore);
      let v2Grant: { id: string; assignmentId: string; qty: string; action: 'REDUCE_SHORT' | 'REDUCE_SPOT' } | undefined;
      if (env.PLUMB_V2_DEMO_GRANT) {
        const [grantId, assignmentId, action, qty, ...extra] = env.PLUMB_V2_DEMO_GRANT.split(':');
        if (!grantId || !/^[a-zA-Z0-9-]{1,64}$/.test(grantId) || !assignmentId ||
            (action !== 'REDUCE_SHORT' && action !== 'REDUCE_SPOT') ||
            !qty || extra.length) throw new Error('PLUMB_V2_DEMO_GRANT requires id:assignment:REDUCE_SHORT|REDUCE_SPOT:qty.');
        v2Grant = { id: grantId, assignmentId, action, qty: positive(qty) };
      }
      if (venue instanceof BybitDemo) {
        demoV2Execution = new V2ExecutionService(venue, demoStore, demoPreviews, {
          writable: env.BYBIT_DEMO_WRITES_ENABLED === 'true', feeBps: env.BYBIT_TAKER_FEE_BPS || '5.5', grant: v2Grant,
        });
      }
    }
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

  // The service will only read in the background when a durable execution requires reconciliation.
  const timer = setInterval(() => {
    if (demo && unresolved(demo.peek().execution)) void demo.status().catch(() => undefined);
    const latestV2 = demoV2Execution?.latest();
    if (latestV2 && ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'].includes(latestV2.state)) {
      void demoV2Execution?.reconcile(latestV2.id).catch(() => undefined);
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
        return json(res, { demoConfigured: demo !== null, demoReason: demo ? null : demoReason });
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
      let selected: RepairService;
      let paperVenue: PaperVenue | null = null;
      if (match[1] === 'paper') {
        if (!ID.test(bearer)) throw new PlumbError('UNAUTHORIZED', 'Open a Judge Mode session.', 401);
        const session = paperSession(bearer);
        selected = session.service;
        paperVenue = session.venue;
      } else {
        if (!demo && match[2] === '/status' && req.method === 'GET') return json(res, unavailable());
        if (!token || !bearer || !timingSafeEqual(hash(bearer), token)) {
          throw new PlumbError('UNAUTHORIZED', 'Unlock the local Bybit Demo session.', 401);
        }
        if (!demo) throw new PlumbError('DEMO_UNAVAILABLE', demoReason, 503);
        selected = demo;
      }
      const route = match[2];
      if (req.method === 'GET') {
        if (route === '/v2/hedges' && !paperVenue) return json(res, demoRegistry?.list() ?? []);
        if (route === '/v2/events' && !paperVenue) return json(res, demoEvents?.list() ?? []);
        if (route === '/v2/events.csv' && !paperVenue) return csv(res, demoEvents?.exportCsv() ?? '');
        if (route === '/v2/executions' && !paperVenue) return json(res, demoV2Execution?.list() ?? []);
        if (route?.startsWith('/v2/execution/') && !paperVenue) {
          const id = requiredId(route.slice('/v2/execution/'.length));
          const record = demoV2Execution?.get(id);
          if (!record) throw new PlumbError('NOT_FOUND', 'V2 execution not found.', 404);
          const current = ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'].includes(record.state)
            ? await demoV2Execution!.reconcile(id) : record;
          return json(res, current);
        }
        if (route?.startsWith('/v2/repair/preview/') && !paperVenue) {
          const preview = demoPreviews?.get(requiredId(route.slice('/v2/repair/preview/'.length)));
          if (!preview) throw new PlumbError('NOT_FOUND', 'V2 repair preview not found.', 404);
          return json(res, preview);
        }
        if (route === '/v2/portfolio' && !paperVenue) {
          if (!(venue instanceof BybitDemo) || !demoRegistry || !demoEvents || !demoPortfolioStore) {
            throw new PlumbError('PORTFOLIO_UNAVAILABLE', 'Authenticated multi-hedge reads are unavailable for this adapter.', 503);
          }
          const assignments = demoRegistry.list();
          const reads = await venue.readAssignedHedges(assignments);
          const previous = demoPortfolioStore.get<Record<string, HedgeObservation>>('portfolio-observations-v2') ?? {};
          const recorded = new Set(demoEvents.list().map(event => event.id));
          const next: Record<string, HedgeObservation> = {};
          for (let index = 0; index < assignments.length; index++) {
            const assignment = assignments[index]!;
            const observation = reads[index]!.observation;
            const before = previous[assignment.id] ?? null;
            let evidence: AccountExecutionEvidence[] = [];
            if (before && (before.spotQty !== observation.spotQty || before.shortQty !== observation.shortQty)) {
              evidence = await venue.executionEvidence(assignment, Math.max(0, observationTime(before) - 5_000))
                .catch(() => []);
            }
            const event = deriveRiskEvent({
              id: `${assignment.id}:${observationTime(observation)}`,
              assignment, before, after: observation, evidence, now: Date.now(), correlationWindowMs: 30_000,
            });
            if (event && !recorded.has(event.id)) {
              demoEvents.append(event);
              recorded.add(event.id);
            }
            next[assignment.id] = observation;
          }
          demoPortfolioStore.set('portfolio-observations-v2', next);
          const overview = portfolioOverview(assignments.map((assignment, index) => ({
            assignment, observation: reads[index]?.observation ?? null,
          })));
          const payload: PortfolioPayload = { ...overview, instruments: Object.fromEntries(reads.map((read, index) =>
            [assignments[index]!.id, read.instrument])) };
          return json(res, payload);
        }
        if (route === '/status' || route === '/hedge') return json(res, await selected.status());
        if (route === '/history') return json(res, selected.recentExecutions());
        if (route?.startsWith('/execution/')) {
          await selected.status();
          const record = selected.execution(requiredId(route.slice('/execution/'.length)));
          if (record) return json(res, record);
        }
      }
      if (req.method === 'POST') {
        if (route === '/v2/repair/confirm' && !paperVenue) {
          const request = await body(req, ['previewId', 'approve']);
          if (request.approve !== true || typeof request.previewId !== 'string') {
            throw new PlumbError('APPROVAL_REQUIRED', 'Explicit approval of one V2 preview is required.', 400);
          }
          if (!demoV2Execution || !demoRegistry) {
            throw new PlumbError('EXECUTION_UNAVAILABLE', 'V2 Demo execution is unavailable.', 503);
          }
          const preview = demoPreviews?.get(requiredId(request.previewId));
          if (!preview) throw new PlumbError('NOT_FOUND', 'V2 repair preview not found.', 404);
          const assignment = demoRegistry.get(preview.assignmentId);
          if (!assignment) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          return json(res, await demoV2Execution.confirm(preview.id, assignment), 202);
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
          if (!(venue instanceof BybitDemo) || !demoRegistry || !demoPreviews) {
            throw new PlumbError('PORTFOLIO_UNAVAILABLE', 'Authenticated V2 repair previews are unavailable.', 503);
          }
          const assignment = demoRegistry.get(request.assignmentId);
          if (!assignment) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          const bounds: ExecutionBounds = {
            maxBookAgeMs: request.maxBookAgeMs as number,
            maxSlippageBps: request.maxSlippageBps,
            maxFeeBps: request.maxFeeBps,
            maxNotionalUsdt: request.maxNotionalUsdt,
          };
          const action = request.action as 'REDUCE_SHORT' | 'REDUCE_SPOT';
          const result = action === 'REDUCE_SHORT'
            ? await venue.repairQuote(assignment, bounds, env.BYBIT_TAKER_FEE_BPS || '5.5')
            : await venue.spotRepairQuote(assignment, bounds, env.BYBIT_TAKER_FEE_BPS || '5.5');
          const { read, quote } = result;
          const createdAt = Date.now();
          const preview = demoPreviews.save({
            id: randomUUID(), assignmentId: assignment.id, pairId: assignment.pairId,
            environment: assignment.environment, action, createdAt, expiresAt: createdAt + 20_000,
            observation: read.observation,
            risk: measureAssignedHedge(assignment, read.observation, [], createdAt),
            instrument: 'instrument' in result ? result.instrument : read.instrument, bounds, quote,
          });
          return json(res, preview, 201);
        }
        if (route === '/v2/hedges' && !paperVenue) {
          const request = await body(req, ['id', 'pairId', 'targetRatio', 'toleranceQty', 'driftThresholdQty', 'reservedSpotQty', 'ownsBothLegs']);
          if (request.ownsBothLegs !== true || typeof request.id !== 'string' || typeof request.pairId !== 'string' ||
              typeof request.targetRatio !== 'string' || typeof request.toleranceQty !== 'string' ||
              typeof request.driftThresholdQty !== 'string' || typeof request.reservedSpotQty !== 'string') {
            throw new PlumbError('INVALID_ASSIGNMENT', 'Confirm ownership and provide exact string quantities.', 400);
          }
          if (!demoRegistry) throw new PlumbError('DEMO_UNAVAILABLE', demoReason, 503);
          const identity = venue instanceof BybitDemo ? venue.identity : 'fixture';
          const registered = demoRegistry.register({
            id: request.id, pairId: request.pairId as HedgePairId, environment: 'AUTHENTICATED_DEMO',
            venue: venue instanceof BybitDemo ? 'bybit-demo' : 'fixture-demo', accountId: identity,
            targetRatio: request.targetRatio, toleranceQty: request.toleranceQty,
            driftThresholdQty: request.driftThresholdQty, reservedSpotQty: request.reservedSpotQty,
          });
          return json(res, registered, 201);
        }
        if (route === '/v2/hedges/remove' && !paperVenue) {
          const request = await body(req, ['id']);
          if (typeof request.id !== 'string') throw new PlumbError('INVALID_ASSIGNMENT', 'Assignment ID is required.', 400);
          if (!demoRegistry?.remove(request.id)) throw new PlumbError('NOT_FOUND', 'Hedge assignment not found.', 404);
          return json(res, { removed: true });
        }
        if (route === '/pair' && !paperVenue) {
          const request = await body(req, ['pairId', 'ownsBothLegs']);
          if (request.pairId !== PAIR || request.ownsBothLegs !== true) {
            throw new PlumbError('INVALID_PAIR', 'Confirm ownership and assignment of both hedge legs.', 400);
          }
          await selected.register();
          return json(res, selected.peek());
        }
        if (route === '/repair/preview') {
          const request = await body(req, ['pairId']);
          if (request.pairId !== PAIR) throw new PlumbError('INVALID_PAIR', 'This hedge pair is unsupported.', 400);
          return json(res, await selected.preview(PAIR), 201);
        }
        if (route === '/repair/confirm') {
          const request = await body(req, ['ticketId', 'approve']);
          if (request.approve !== true) throw new PlumbError('APPROVAL_REQUIRED', 'Explicit approval is required.', 400);
          return json(res, await selected.confirm(requiredId(request.ticketId)), 202);
        }
        if (route === '/repair/cancel') {
          const request = await body(req, ['ticketId']);
          await selected.cancel(requiredId(request.ticketId));
          return json(res, { cancelled: true });
        }
        if (route === '/scenario' && paperVenue) {
          const request = await body(req, ['action']);
          const action = request.action;
          if (action !== 'break' && action !== 'reset') throw new PlumbError('INVALID_REQUEST', 'Unknown scenario.', 400);
          const isolated = paperVenue;
          await selected.changePaper(() => isolated.scenario(action));
          return json(res, selected.peek());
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
