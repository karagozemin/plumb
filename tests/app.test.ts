import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { OsEventTypeList } from '@evenrealities/even_hub_sdk';
import type { EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { createApi } from '../server/http.ts';
import { PaperVenue } from '../shared/paper.ts';
import { RepairService } from '../shared/repair.ts';
import { PAIR, PlumbError } from '../shared/types.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import { portfolioOverview } from '../shared/portfolio.ts';
import type { HedgeObservation, PortfolioPayload } from '../shared/portfolio.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import type { V2ExecutionRecord } from '../shared/v2-execution.ts';
import type { V2ExecutionVenue } from '../shared/v2-execution.ts';
import type { AuthenticatedHedgeRead } from '../shared/portfolio.ts';
import type { V3RiskPayload, V3VenueRiskObservation } from '../shared/v3-risk.ts';
import type { Execution, HedgeStatus, Mode, Ticket } from '../shared/types.ts';
import { EmbeddedV2Venue, embeddedPaper } from '../src/client.ts';
import type { AppClient } from '../src/client.ts';
import { gestureOf, voiceGestureOf } from '../src/glasses.ts';
import { LensController } from '../src/lens.ts';
import { clock, FixtureVenue, memory, options, snapshot } from './fixtures.ts';

function portfolioFixture(identity: string, spotQty: string, shortQty: string, advanced = false): V2ExecutionVenue & {
  identity: string; readV3RiskObservation?: () => Promise<V3VenueRiskObservation>;
} {
  const venue: V2ExecutionVenue & { identity: string; readV3RiskObservation?: () => Promise<V3VenueRiskObservation> } = {
    identity,
    async readAssignedHedges(assignments): Promise<AuthenticatedHedgeRead[]> {
      const at = Date.now();
      return assignments.map(assignment => ({
        observation: { assignmentId: assignment.id, environment: assignment.environment, spotQty, shortQty,
          refPrice: '60000', spotObservedAt: at, shortObservedAt: at, priceObservedAt: at,
          instrumentObservedAt: at, connection: 'FRESH', supported: true },
        instrument: { step: '0.001', priceStep: '0.1', minQty: '0.001', maxMarketQty: '10', minNotional: '5', trading: true },
      }));
    },
    async repairQuote() { throw new Error('not used'); },
    async spotRepairQuote() { throw new Error('not used'); },
    async submitAssignedReduceShort() { throw new Error('not used'); },
    async assignedOrderEvidence() { throw new Error('not used'); },
    async submitAssignedSpotReduction() { throw new Error('not used'); },
    async assignedSpotOrderEvidence() { throw new Error('not used'); },
  };
  if (advanced) venue.readV3RiskObservation = async () => {
    const at = Date.now();
    return {
      spotPrice: { price: '60000', observedAt: at, source: 'FIXTURE_SPOT' },
      perpetualPrice: { price: '60030', observedAt: at, source: 'FIXTURE_SWAP' },
      funding: { rate: '0.0001', intervalHours: 8, nextFundingAt: at + 3_600_000,
        observedAt: at, source: 'FIXTURE_FUNDING', kind: 'CURRENT' },
      liquidation: { liquidationPrice: '66000', markPrice: '60000', observedAt: at,
        source: 'FIXTURE_POSITION', marginMode: 'CROSS' },
    };
  };
  return venue;
}

test('T16 HTTP enforces origin, exact payloads and attachment to the correct mode and paper session', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'plumb-http-'));
  const demo = new FixtureVenue();
  let api: ReturnType<typeof createApi> | undefined;
  const server = createServer((req, res) => { void api?.handle(req, res, req.url ?? '/'); });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  api = createApi({
    port: address.port, dataDir: directory, testVenue: demo,
    env: { PLUMB_DEMO_ACCESS_TOKEN: 'fixture-local-code-32-characters-long', BYBIT_DEMO_WRITES_ENABLED: 'true' },
  });
  async function request<T>(route: string, body?: object, token?: string, origin = base) {
    const response = await fetch(base + '/api/' + route, {
      method: body ? 'POST' : 'GET', headers: { Origin: origin,
        ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, value: await response.json() as T };
  }
  try {
    const demoToken = 'fixture-local-code-32-characters-long';
    assert.equal((await request('demo/v2/hedges')).status, 401);
    const registration = {
      id: 'btc-primary', pairId: PAIR, venue: 'fixture-demo', targetRatio: '1', toleranceQty: '0',
      driftThresholdQty: '0.001', reservedSpotQty: '0.01', ownsBothLegs: true,
    };
    assert.equal((await request<HedgeAssignment>('demo/v2/hedges', registration, demoToken)).status, 201);
    assert.equal((await request('demo/v2/hedges', { ...registration, id: 'btc-copy' }, demoToken)).status, 409);
    assert.equal((await request('demo/v2/hedges', { ...registration, extra: true }, demoToken)).status, 400);
    const registered = await request<HedgeAssignment[]>('demo/v2/hedges', undefined, demoToken);
    assert.deepEqual(registered.value.map(value => value.id), ['btc-primary']);
    const unavailable = await request<PortfolioPayload>('demo/v2/portfolio', undefined, demoToken);
    assert.equal(unavailable.status, 200);
    assert.equal(unavailable.value.items[0]?.connection, 'OFFLINE');
    assert.deepEqual((await request<unknown[]>('demo/v2/events', undefined, demoToken)).value, []);
    const first = await request<{ id: string }>('paper/session', {});
    assert.equal(first.status, 201);
    const one = first.value.id;
    await setTimeout(170);
    const two = (await request<{ id: string }>('paper/session', {})).value.id;
    assert.notEqual(one, two);
    assert.equal((await request('paper/scenario', { action: 'break' }, one, 'https://invalid.example')).status, 403);
    assert.equal((await request('demo/repair/confirm', { ticketId: one, approve: true }, one)).status, 401);
    assert.equal((await request('paper/scenario', { action: 'break' }, one)).status, 200);
    assert.equal((await request<HedgeStatus>('paper/status', undefined, two)).value.risk.state, 'BALANCED');
    const draft = await request<Ticket>('paper/repair/preview', { pairId: PAIR }, one);
    assert.equal(draft.status, 201);
    const ticketId = draft.value.id;
    assert.equal((await request('paper/repair/confirm', { ticketId, approve: false }, one)).status, 400);
    assert.equal((await request('paper/repair/confirm', { ticketId, approve: true, qty: '100' }, one)).status, 400);
    assert.equal((await request('paper/repair/confirm', { ticketId, approve: true }, two)).status, 409);
    assert.equal((await request('paper/repair/confirm', { ticketId, approve: true }, one)).status, 202);
    const result = await request<Execution>('paper/execution/' + ticketId, undefined, one);
    assert.equal(result.value.state, 'VERIFIED');
    assert.equal(result.value.afterRisk?.netUsdt, '0');
    assert.equal(result.value.ticket.mode, 'paper');
    assert.equal((await request('paper/execution/' + ticketId, undefined, two)).status, 404);
    assert.equal(demo.submitted.length, 0);
  } finally {
    await new Promise<void>(resolve => { server.close(() => resolve()); });
    api.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('V2 HTTP routes one portfolio across independently bound Demo venues and isolates venue loss', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'plumb-multivenue-'));
  let api: ReturnType<typeof createApi> | undefined;
  const server = createServer((req, res) => { void api?.handle(req, res, req.url ?? '/'); });
  await new Promise<void>(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const token = 'portfolio-local-code-32-characters-long';
  let at = Date.now();
  t.mock.method(Date, 'now', () => at);
  const bybit = portfolioFixture('bybit-identity', '0.006', '0.010');
  const bybitRead = bybit.readAssignedHedges.bind(bybit);
  let bybitUnavailable = false;
  bybit.readAssignedHedges = async assignments => {
    if (bybitUnavailable) throw new PlumbError('AUTH_ERROR', 'Bybit fixture credentials were rejected.');
    return bybitRead(assignments);
  };
  api = createApi({
    port: address.port, dataDir: directory, env: { PLUMB_DEMO_ACCESS_TOKEN: token },
    testV2Venues: {
      'bybit-demo': bybit,
      'okx-demo': portfolioFixture('okx-identity', '0.020', '0.020', true),
    },
  });
  const request = async <T>(route: string, payload?: object) => {
    const response = await fetch(`${base}/api/${route}`, { method: payload ? 'POST' : 'GET',
      headers: { Origin: base, Authorization: `Bearer ${token}`, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      body: payload ? JSON.stringify(payload) : undefined });
    return { status: response.status, value: await response.json() as T };
  };
  try {
    const modes = await fetch(`${base}/api/modes`, { headers: { Origin: base } }).then(response => response.json()) as { demoVenues: string[] };
    assert.deepEqual(modes.demoVenues.sort(), ['bybit-demo', 'okx-demo']);
    const register = (id: string, venue: string) => request('demo/v2/hedges', {
      id, pairId: PAIR, venue, targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001',
      reservedSpotQty: '0', ownsBothLegs: true,
    });
    assert.equal((await register('bybit-btc', 'bybit-demo')).status, 201);
    assert.equal((await register('okx-btc', 'okx-demo')).status, 201);
    const status = await request<HedgeStatus>('demo/status');
    assert.equal(status.value.configured, true);
    assert.equal(status.value.connection, 'FRESH');
    const portfolio = await request<PortfolioPayload>('demo/v2/portfolio');
    assert.equal(portfolio.status, 200);
    assert.deepEqual(portfolio.value.venues, { 'bybit-demo': 'FRESH', 'okx-demo': 'FRESH' });
    assert.deepEqual(portfolio.value.items.map(item => [item.assignmentId, item.state, item.netQuantity]), [
      ['bybit-btc', 'SHORT_EXCESS', '-0.004'], ['okx-btc', 'BALANCED', '0'],
    ]);
    const advanced = await request<V3RiskPayload>('demo/v3/risk');
    assert.equal(advanced.status, 200);
    assert.deepEqual(advanced.value.reports.map(report => [report.relationshipId, report.basis.pct,
      report.funding.estimatedPaymentQuote, report.liquidation.distancePct]),
    [['okx-btc', '0.050000', '0.12006', '10.0000']]);
    assert.deepEqual(advanced.value.unavailable, [
      { assignmentId: 'bybit-btc', reason: 'bybit-demo has no verified V3 risk adapter.' },
    ]);
    const audit = await request<{ entries: Array<{ evidenceId: string }> }>('demo/v3/audit');
    assert.ok(audit.value.entries.some(entry => entry.evidenceId.startsWith('v3-risk:okx-btc:')));
    bybitUnavailable = true;
    at += 2_001;
    const partial = await request<PortfolioPayload>('demo/v2/portfolio');
    assert.deepEqual(partial.value.venues, { 'bybit-demo': 'AUTH_ERROR', 'okx-demo': 'FRESH' });
    assert.deepEqual(partial.value.items.map(item => [item.venue, item.connection, item.netQuantity]), [
      ['bybit-demo', 'AUTH_ERROR', null], ['okx-demo', 'FRESH', '0'],
    ]);
    assert.equal((await request<HedgeStatus>('demo/status')).value.portfolioConnection, 'FRESH');
    bybitUnavailable = false;
    at += 2_001;
    assert.deepEqual((await request<PortfolioPayload>('demo/v2/portfolio')).value.venues,
      { 'bybit-demo': 'FRESH', 'okx-demo': 'FRESH' });
  } finally {
    api.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
});

for (const venue of ['okx-demo', 'bybit-demo']) {
  test(`V2 ${venue} alone follows signed observations through startup, staleness and reconnection`, async t => {
    const directory = mkdtempSync(join(tmpdir(), 'plumb-single-venue-'));
    let api: ReturnType<typeof createApi> | undefined;
    const server = createServer((req, res) => { void api?.handle(req, res, req.url ?? '/'); });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const token = 'single-venue-local-code-32-characters-long';
    let at = Date.now();
    t.mock.method(Date, 'now', () => at);
    const adapter = portfolioFixture(venue, '0.996', '0.996');
    const read = adapter.readAssignedHedges.bind(adapter);
    let state = 'FRESH';
    let requests = 0;
    adapter.readAssignedHedges = async assignments => {
      requests++;
      if (state === 'OFFLINE') throw new PlumbError('OFFLINE', 'Fixture disconnected.');
      const reads = await read(assignments);
      if (state === 'STALE') reads[0]!.observation.spotObservedAt -= 11_000;
      return reads;
    };
    api = createApi({ port: address.port, dataDir: directory, env: { PLUMB_DEMO_ACCESS_TOKEN: token },
      testV2Venues: { [venue]: adapter } });
    const request = async <T>(route: string, payload?: object): Promise<T> => {
      const response = await fetch(origin + '/api/demo/' + route, { method: payload ? 'POST' : 'GET',
        headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: payload ? JSON.stringify(payload) : undefined });
      assert.ok(response.ok);
      return response.json() as Promise<T>;
    };
    try {
      assert.equal((await request<HedgeStatus>('status')).connection, 'CONNECTING');
      assert.equal(requests, 0);
      await request('v2/hedges', { id: 'eth-primary', pairId: 'eth-spot-ethusdt-short', venue, targetRatio: '1',
        toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0', ownsBothLegs: true });
      const [status, portfolio] = await Promise.all([request<HedgeStatus>('status'), request<PortfolioPayload>('v2/portfolio')]);
      assert.equal(requests, 1);
      assert.equal(status.connection, 'FRESH');
      assert.equal(status.registered, true);
      assert.equal(status.snapshot, null);
      assert.deepEqual(portfolio.venues, { [venue]: 'FRESH' });
      assert.equal(portfolio.items[0]?.matchedPct, '100.000000');
      for (const connection of ['STALE', 'OFFLINE', 'FRESH']) {
        state = connection;
        at += 2_001;
        assert.equal((await request<HedgeStatus>('status')).connection, connection);
        const latest = await request<PortfolioPayload>('v2/portfolio');
        assert.equal(latest.venues?.[venue], connection);
        assert.equal(latest.items[0]?.spotQty, connection === 'FRESH' ? '0.996' : null);
      }
    } finally {
      api.close();
      await new Promise<void>(resolve => server.close(() => resolve()));
      rmSync(directory, { recursive: true, force: true });
    }
  });
}

test('hosted Paper V2 runs book-aware approval, fill evidence and refreshed portfolio end to end', async () => {
  const api = embeddedPaper(true);
  assert.equal(api.portfolioMode, true);
  const before = await api.portfolio!();
  assert.deepEqual(before.items.map(item => [item.asset, item.state]), [
    ['BTC', 'SHORT_EXCESS'], ['SOL', 'SPOT_EXCESS'], ['ETH', 'BALANCED'],
  ]);
  const preview = await api.previewV2!({ assignmentId: 'paper-btc', action: 'REDUCE_SHORT',
    maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '500' });
  assert.equal(preview.quote.qty, '0.004');
  assert.equal(preview.environment, 'PAPER');
  const execution = await api.confirmV2!(preview.id);
  assert.equal(execution.state, 'VERIFIED');
  assert.equal(execution.fills.length, 1);
  assert.equal(execution.after?.shortQty, '0.006');
  const after = await api.portfolio!();
  assert.equal(after.items.find(item => item.assignmentId === 'paper-btc')?.state, 'BALANCED');
});

test('hosted Paper V2 persists order evidence and account mutation across venue restart', async () => {
  const store = memory();
  const assignment: HedgeAssignment = {
    id: 'paper-btc', pairId: PAIR, environment: 'PAPER', venue: 'paper-simulator', accountId: 'browser-session',
    targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0',
  };
  const linkId = `plumb2-${'c'.repeat(29)}`;
  const first = new EmbeddedV2Venue(store, [assignment]);
  const orderId = await first.submitAssignedReduceShort(assignment, '0.004', linkId, '10', '60060');
  const restarted = new EmbeddedV2Venue(store, [assignment]);
  const evidence = await restarted.assignedOrderEvidence(assignment, linkId, orderId);
  assert.equal(evidence.state, 'FILLED');
  assert.equal(evidence.cumulativeQty, '0.004');
  assert.equal((await restarted.readAssignedHedges([assignment]))[0]?.observation.shortQty, '0.006');
});

test('T17 SDK envelopes route zero-valued tap, swipe and double-tap without mistaking unrelated events for tap', () => {
  const E = OsEventTypeList;
  assert.equal(gestureOf({ sysEvent: {} } as EvenHubEvent), 'tap');
  assert.equal(gestureOf({ textEvent: { eventType: E.SCROLL_BOTTOM_EVENT } } as EvenHubEvent), 'down');
  assert.equal(gestureOf({ textEvent: { eventType: E.DOUBLE_CLICK_EVENT }, sysEvent: {} } as EvenHubEvent), 'back');
  assert.equal(gestureOf({ sysEvent: { eventType: E.LONG_PRESS_RELEASE_EVENT } } as EvenHubEvent), null);
  assert.equal(gestureOf({ audioEvent: {} } as EvenHubEvent), null);
  assert.equal(gestureOf({ sysEvent: { eventType: E.FOREGROUND_EXIT_EVENT } } as EvenHubEvent), null);
});

test('T17 voice hold and release route from every SDK event envelope without becoming a tap', () => {
  const E = OsEventTypeList;
  assert.equal(voiceGestureOf({ sysEvent: { eventType: E.LONG_PRESS_EVENT } } as EvenHubEvent), 'start');
  assert.equal(voiceGestureOf({ textEvent: { eventType: E.LONG_PRESS_RELEASE_EVENT } } as EvenHubEvent), 'stop');
  assert.equal(voiceGestureOf({ listEvent: { eventType: E.LONG_PRESS_EVENT } } as EvenHubEvent), 'start');
  assert.equal(voiceGestureOf({ audioEvent: {} } as EvenHubEvent), null);
  assert.equal(gestureOf({ textEvent: { eventType: E.LONG_PRESS_RELEASE_EVENT } } as EvenHubEvent), null);
});

test('T17 G2 controller starts at CANCEL; deliberate swipe plus tap repairs, including repeat input', async () => {
  let now = Date.now();
  const store = memory();
  const venue = new PaperVenue(store, () => now);
  const service = new RepairService(venue, store, { ...options, now: () => now });
  let attempts = 0;
  const api: AppClient = {
    mode: 'paper', status: () => service.status(), preview: () => service.preview(PAIR),
    confirm: id => { attempts++; return service.confirm(id); }, cancel: id => service.cancel(id),
    scenario: action => service.changePaper(() => venue.scenario(action)), register: () => service.status(),
  };
  const lens = new LensController(api, () => assert.fail('Unexpected app exit'));
  await lens.refresh();
  now += 2_500;
  await lens.refresh();
  assert.equal(lens.frame().code, 'monitor');
  await lens.scenario('break');
  now += 2_500;
  await lens.refresh();
  assert.equal(lens.frame().code, 'alert');
  await lens.input('tap');
  await lens.input('tap');
  assert.equal(lens.frame().code, 'preview');
  await lens.input('tap');
  assert.equal(lens.frame().code, 'confirm');
  assert.equal(lens.selectedConfirm, false);
  await lens.input('tap');
  assert.equal(attempts, 0);
  assert.equal(lens.frame().code, 'detail');
  await lens.input('tap');
  await lens.input('tap');
  await lens.input('down');
  assert.equal(lens.frame().code, 'armed');
  await Promise.all([lens.input('tap'), lens.input('tap')]);
  await lens.refresh();
  assert.equal(attempts, 1);
  assert.equal(lens.frame().code, 'verified');
});

test('V3 voice inspection returns deterministic financial context without creating authorization', async () => {
  const api = embeddedPaper(true);
  const lens = new LensController(api, () => assert.fail('Unexpected app exit'));
  lens.start();
  await setTimeout(20);
  await lens.typedVoice('What is my biggest risk?');
  assert.match(lens.voiceState.message, /BTC ranks first.*USDT net/);
  await lens.typedVoice('Show funding costs');
  assert.match(lens.voiceState.message, /unavailable.*no rate/i);
  await lens.typedVoice('Show the latest execution receipt');
  assert.equal(lens.voiceState.message, 'No execution receipt is available.');
  assert.equal(lens.activeTicket, null);
  lens.stop();
});

test('T18 large values remain compact and lose financial classification on offline data', async () => {
  const demo = new FixtureVenue();
  demo.patch = { spotQty: '600000000000', shortQty: '900000000000', refPrice: '1000000' };
  const repair = new RepairService(demo, memory(), { ...options, now: () => demo.at });
  const api: AppClient = {
    mode: 'demo', status: () => repair.status(), preview: () => repair.preview(PAIR), confirm: id => repair.confirm(id),
    cancel: id => repair.cancel(id), scenario: async () => {}, register: async () => { await repair.register(); return repair.status(); },
  };
  const lens = new LensController(api, () => {});
  await lens.register();
  demo.at += 2500;
  await lens.refresh();
  assert.equal(lens.frame().title, 'HEDGE BROKEN');
  assert.match(lens.frame().primary, /^−3\.00e17 USDT$/);
  demo.at = clock.epoch + 20_000;
  demo.onRead = async () => snapshot({ spotObservedAt: demo.at - 20_000 }, demo.at);
  await lens.refresh();
  assert.equal(lens.frame().title, 'DATA STALE');
  assert.equal(lens.frame().mode, 'DEMO PORTFOLIO');
  assert.equal(lens.status.risk.netUsdt, null);
});

test('V2 companion and G2 render the signed portfolio independently of legacy status and disarm on data loss', async t => {
  let wallTime = Date.now();
  t.mock.method(Date, 'now', () => wallTime);
  const demo = new FixtureVenue();
  const repair = new RepairService(demo, memory(), { ...options, now: () => demo.at });
  await repair.register();
  const assignment = (id: string, pairId: HedgeAssignment['pairId']): HedgeAssignment => ({
    id, pairId, environment: 'AUTHENTICATED_DEMO', venue: 'fixture-demo', accountId: 'fixture',
    targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0',
  });
  const observation = (value: HedgeAssignment, spotQty: string, shortQty: string, refPrice: string): HedgeObservation => ({
    assignmentId: value.id, environment: value.environment, spotQty, shortQty, refPrice,
    spotObservedAt: demo.at, shortObservedAt: demo.at, priceObservedAt: demo.at, instrumentObservedAt: demo.at,
    connection: 'FRESH', supported: true,
  });
  const btcAssignment = assignment('btc-primary', 'btc-spot-btcusdt-short');
  const ethAssignment = assignment('eth-primary', 'eth-spot-ethusdt-short');
  const overview = portfolioOverview([
    { assignment: btcAssignment, observation: observation(btcAssignment, '0.006', '0.010', '60000') },
    { assignment: ethAssignment, observation: observation(ethAssignment, '2', '2', '3000') },
  ], ['-5', '5'], demo.at);
  const portfolio: PortfolioPayload = { ...overview, instruments: {} };
  let confirmations = 0;
  let lensPreview: V2RepairPreview;
  let offline = false;
  const api: AppClient = {
    mode: 'demo', status: async () => {
      if (offline) throw new PlumbError('OFFLINE', 'Local Demo service unavailable.');
      return { ...await repair.status(), connection: 'AUTH_ERROR', registered: false };
    },
    portfolio: async () => portfolio,
    preview: () => repair.preview(PAIR), confirm: id => repair.confirm(id), cancel: id => repair.cancel(id),
    scenario: async () => {}, register: async () => repair.status(),
    confirmV2: async () => {
      confirmations++;
      return { id: lensPreview.id, assignment: btcAssignment, preview: lensPreview,
        linkId: 'plumb2-' + 'a'.repeat(29), orderId: 'order', state: 'VERIFIED', exchangeStatus: 'Filled',
        fills: [{ id: 'fill', qty: '0.004', price: '60000', at: demo.at }], filledQty: '0.004',
        startedAt: demo.at, updatedAt: demo.at, after: observation(btcAssignment, '0.006', '0.006', '60000'),
        afterRisk: null, note: 'Verified fixture.' } satisfies V2ExecutionRecord;
    },
  };
  const lens = new LensController(api, () => assert.fail('Unexpected exit'));
  assert.equal(lens.frame().code, 'offline');
  await lens.refresh();
  assert.equal(lens.frame().code, 'risk-radar');
  assert.equal(lens.portfolio?.items[0]?.connection, 'FRESH');
  assert.match(lens.frame().primary, /^BTC/);
  await lens.input('down');
  assert.match(lens.frame().primary, /^ETH/);
  await lens.input('tap');
  assert.equal(lens.frame().code, 'radar-detail');
  assert.match(lens.frame().primary, /SPOT \+2/);
  await lens.input('back');
  assert.equal(lens.frame().code, 'risk-radar');
  lensPreview = {
    id: '33333333-3333-4333-8333-333333333333', assignmentId: btcAssignment.id,
    pairId: btcAssignment.pairId, environment: btcAssignment.environment, action: 'REDUCE_SHORT',
    createdAt: demo.at, expiresAt: demo.at + 20_000,
    observation: observation(btcAssignment, '0.006', '0.010', '60000'), risk: overview.items[0]!,
    instrument: { step: '0.001', minQty: '0.001', maxMarketQty: '10', minNotional: '5', trading: true },
    bounds: { maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '500' },
    quote: { symbol: 'BTCUSDT', side: 'Buy', reduceOnly: true, qty: '0.004', referencePrice: '60000',
      bestBid: '59990', bestAsk: '60010', midPrice: '60000', averageFillPrice: '60010', worstFillPrice: '60010',
      grossNotionalUsdt: '240.04', estimatedFeeUsdt: '0.132', spreadBps: '3.3333', slippageBps: '1.6667',
      priceBound: '60060', expectedNetQty: '0', bookObservedAt: demo.at, bookAgeMs: 0, levelsConsumed: 1 },
  };
  lens.reviewV2(lensPreview);
  await lens.input('tap');
  assert.equal(lens.frame().code, 'v2-confirm');
  await lens.input('tap');
  assert.equal(confirmations, 0);
  lens.reviewV2(lensPreview);
  await lens.input('tap');
  await lens.input('down');
  assert.equal(lens.frame().code, 'v2-armed');
  assert.match(lens.frame().secondary, /60060 USDT/);
  wallTime += 10_001;
  assert.equal(lens.portfolio?.items[0]?.connection, 'STALE');
  assert.equal(lens.frame().code, 'v2-blocked');
  await lens.input('tap');
  assert.equal(confirmations, 0);
  assert.equal(lens.canPrepareV2(btcAssignment.id), false);
  offline = true;
  await lens.refresh();
  assert.equal(Boolean(lens.portfolio), false);
  assert.equal(lens.frame().code, 'offline');
  offline = false;
  await lens.refresh();
  assert.equal(lens.portfolio?.items[0]?.connection, 'FRESH');
  lens.reviewV2(lensPreview);
  await lens.input('tap');
  assert.equal(lens.frame().code, 'v2-confirm');
  await lens.input('down');
  await lens.input('tap');
  assert.equal(confirmations, 1);
  assert.equal(lens.frame().code, 'v2-receipt');
});

test('an authenticated portfolio response cannot repopulate the companion or G2 after switching mode', async () => {
  let startRead!: () => void;
  let finishRead!: (value: PortfolioPayload) => void;
  const started = new Promise<void>(resolve => { startRead = resolve; });
  const pending = new Promise<PortfolioPayload>(resolve => { finishRead = resolve; });
  const paper = embeddedPaper();
  let mode: Mode = 'demo';
  const api: AppClient = { ...paper, get mode() { return mode; },
    status: async () => ({ ...await paper.status(), mode }),
    portfolio: () => { startRead(); return pending; },
  };
  const lens = new LensController(api, () => {});
  const refresh = lens.refresh();
  await started;
  mode = 'paper';
  lens.resetView();
  finishRead({ ...portfolioOverview([]), instruments: {}, venues: { 'okx-demo': 'FRESH' } });
  await refresh;
  await lens.refresh();
  assert.equal(lens.status.mode, 'paper');
  assert.equal(lens.portfolio, null);
  assert.equal(lens.frame().mode, 'PAPER DEMO');
});
