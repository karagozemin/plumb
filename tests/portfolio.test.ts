import test from 'node:test';
import assert from 'node:assert/strict';
import { HedgeRegistry, HedgeRegistryStore, HEDGE_DEFINITIONS } from '../shared/registry.ts';
import type { HedgeAssignment, HedgeEnvironment, HedgePairId } from '../shared/registry.ts';
import { measureAssignedHedge, portfolioOverview } from '../shared/portfolio.ts';
import type { HedgeObservation } from '../shared/portfolio.ts';
import { clock } from './fixtures.ts';
import { memory } from './fixtures.ts';
import { D } from '../shared/hedge.ts';

function assignment(id: string, pairId: HedgePairId, environment: HedgeEnvironment = 'AUTHENTICATED_DEMO'): HedgeAssignment {
  return {
    id, pairId, environment, venue: 'bybit-demo', accountId: 'account-a', targetRatio: '1',
    toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0',
  };
}

function observation(a: HedgeAssignment, patch: Partial<HedgeObservation> = {}): HedgeObservation {
  return {
    assignmentId: a.id, environment: a.environment, spotQty: '1', shortQty: '1', refPrice: '2000',
    spotObservedAt: clock.epoch, shortObservedAt: clock.epoch, priceObservedAt: clock.epoch,
    instrumentObservedAt: clock.epoch, connection: 'FRESH', supported: true, ...patch,
  };
}

test('v2 registry exposes only explicit BTC, ETH and SOL linear one-way hedge definitions', () => {
  assert.deepEqual(Object.values(HEDGE_DEFINITIONS).map(value => value.asset), ['BTC', 'ETH', 'SOL']);
  for (const value of Object.values(HEDGE_DEFINITIONS)) {
    assert.equal(value.shortSymbol, value.asset + 'USDT');
    assert.equal(value.instrumentType, 'LINEAR_PERPETUAL');
    assert.equal(value.positionMode, 'ONE_WAY');
  }
});

test('v2 registry accepts independent assets and rejects shared wallet or position ownership', () => {
  const btc = assignment('btc-primary', 'btc-spot-btcusdt-short');
  const eth = assignment('eth-primary', 'eth-spot-ethusdt-short');
  const registry = new HedgeRegistry([btc, eth]);
  assert.deepEqual(registry.list().map(value => value.id), ['btc-primary', 'eth-primary']);
  assert.throws(() => registry.register({ ...btc, id: 'btc-duplicate' }), { code: 'SHARED_SPOT_BALANCE' });
  assert.throws(() => registry.register({ ...btc }), { code: 'DUPLICATE_ASSIGNMENT' });
  assert.equal(registry.register({ ...btc, id: 'btc-other', accountId: 'account-b' }).accountId, 'account-b');
  assert.equal(registry.remove('btc-primary'), true);
  assert.equal(registry.list().length, 2);
});

test('v2 registry store persists validated assignments across service instances', () => {
  const store = memory();
  new HedgeRegistryStore(store).register(assignment('btc-primary', 'btc-spot-btcusdt-short'));
  const reopened = new HedgeRegistryStore(store);
  assert.equal(reopened.list()[0]?.id, 'btc-primary');
  assert.equal(reopened.remove('btc-primary'), true);
  assert.deepEqual(new HedgeRegistryStore(store).list(), []);
});

test('v2 measurement keeps target mismatch separate from signed directional exposure', () => {
  const eth = assignment('eth-primary', 'eth-spot-ethusdt-short');
  const risk = measureAssignedHedge(eth, observation(eth, { spotQty: '2', shortQty: '2.5', refPrice: '3000' }), ['-10', '5'], clock.epoch);
  assert.equal(risk.state, 'SHORT_EXCESS');
  assert.equal(risk.netQuantity, '-0.5');
  assert.equal(risk.netUsdt, '-1500');
  assert.equal(risk.targetMismatchQty, '0.5');
  assert.deepEqual(risk.stress, [
    { shockPct: '-10', estimatedDirectionalPnlUsdt: '150' },
    { shockPct: '5', estimatedDirectionalPnlUsdt: '-75' },
  ]);
});

test('v2 observations fail closed across environments and become stale per pair', () => {
  const sol = assignment('sol-primary', 'sol-spot-solusdt-short');
  assert.throws(() => measureAssignedHedge(sol, observation(sol, { environment: 'PAPER' }), ['5'], clock.epoch),
    { code: 'SOURCE_MISMATCH' });
  const stale = measureAssignedHedge(sol, observation(sol, { spotObservedAt: clock.epoch - 10_001 }), ['5'], clock.epoch);
  assert.equal(stale.connection, 'STALE');
  assert.equal(stale.state, 'UNKNOWN');
  assert.equal(stale.netUsdt, null);
});

test('v2 portfolio ranks unavailable and largest drift risks before balanced pairs', () => {
  const btc = assignment('btc-primary', 'btc-spot-btcusdt-short');
  const eth = assignment('eth-primary', 'eth-spot-ethusdt-short');
  const sol = assignment('sol-primary', 'sol-spot-solusdt-short');
  const overview = portfolioOverview([
    { assignment: btc, observation: observation(btc, { spotQty: '0.9', shortQty: '1', refPrice: '60000' }) },
    { assignment: eth, observation: observation(eth) },
    { assignment: sol, observation: observation(sol, { connection: 'OFFLINE' }) },
  ], ['-5', '5'], clock.epoch);
  assert.deepEqual(overview.items.map(item => item.assignmentId), ['sol-primary', 'btc-primary', 'eth-primary']);
  assert.equal(overview.drifted, 1);
  assert.equal(overview.unavailable, 1);
  assert.equal(overview.totalAbsoluteNetUsdt, '6000');
});

test('v2 empty portfolio has stable zero totals', () => {
  assert.deepEqual(portfolioOverview([], ['-5', '5'], clock.epoch), {
    generatedAt: clock.epoch, items: [], drifted: 0, unavailable: 0, totalAbsoluteNetUsdt: '0',
  });
});

test('generated hedge measurements preserve signed exposure and target-mismatch identities', () => {
  let seed = 0xc0ffee;
  const next = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 0x1_0000_0000);
  for (let index = 0; index < 1_000; index++) {
    const ratio = new D(0.1 + next() * 4).toDecimalPlaces(4);
    const spot = new D(next() * 100).toDecimalPlaces(6);
    const short = new D(next() * 100).toDecimalPlaces(6);
    const price = new D(1 + next() * 100_000).toDecimalPlaces(2);
    const hedge = { ...assignment(`generated-${index}`, 'btc-spot-btcusdt-short'),
      targetRatio: ratio.toFixed(), driftThresholdQty: '0', toleranceQty: '0' };
    const risk = measureAssignedHedge(hedge, observation(hedge, {
      spotQty: spot.toFixed(), shortQty: short.toFixed(), refPrice: price.toFixed(),
    }), [], clock.epoch);
    assert.equal(new D(risk.netQuantity!).eq(spot.minus(short)), true);
    assert.equal(new D(risk.netUsdt!).eq(spot.minus(short).times(price)), true);
    assert.equal(new D(risk.targetMismatchQty!).eq(short.minus(spot.times(ratio))), true);
    if (risk.state === 'SHORT_EXCESS') assert.equal(short.gt(spot.times(ratio)), true);
    if (risk.state === 'SPOT_EXCESS') assert.equal(short.lt(spot.times(ratio)), true);
  }
});
