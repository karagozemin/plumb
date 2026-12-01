import assert from 'node:assert/strict';
import test from 'node:test';
import { V2PreviewStore } from '../shared/v2-repair.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import { memory } from './fixtures.ts';
import { V2ExecutionService } from '../shared/v2-execution.ts';
import type { V2ExecutionVenue } from '../shared/v2-execution.ts';
import type { AuthenticatedHedgeRead } from '../shared/portfolio.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import type { OrderEvidence } from '../shared/types.ts';
import type { ReduceShortQuote, ReduceSpotQuote } from '../shared/liquidity.ts';
import type { KeyValueStore } from '../shared/adapter.ts';

const now = 4_000_000;
const preview: V2RepairPreview = {
  id: '11111111-1111-4111-8111-111111111111', assignmentId: 'btc-primary',
  pairId: 'btc-spot-btcusdt-short', environment: 'AUTHENTICATED_DEMO', createdAt: now, expiresAt: now + 20_000,
  action: 'REDUCE_SHORT',
  observation: {
    assignmentId: 'btc-primary', environment: 'AUTHENTICATED_DEMO', spotQty: '0.006', shortQty: '0.010',
    refPrice: '60000', spotObservedAt: now, shortObservedAt: now, priceObservedAt: now,
    instrumentObservedAt: now, connection: 'FRESH', supported: true,
  },
  risk: {
    assignmentId: 'btc-primary', pairId: 'btc-spot-btcusdt-short', asset: 'BTC', venue: 'bybit-demo', environment: 'AUTHENTICATED_DEMO',
    connection: 'FRESH', state: 'SHORT_EXCESS', netQuantity: '-0.004', netUsdt: '-240', targetShortQty: '0.006',
    targetMismatchQty: '0.004', matchedPct: '60', mismatchPct: '40', drifted: true, observedAt: now, ageMs: 0, freshUntil: now + 10_000,
    stress: [], reason: null, spotQty: '0.006', shortQty: '0.01', refPrice: '60000',
  },
  instrument: { step: '0.001', minQty: '0.001', maxMarketQty: '10', minNotional: '5', trading: true },
  bounds: { maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '500' },
  quote: {
    symbol: 'BTCUSDT', side: 'Buy', reduceOnly: true, qty: '0.004', referencePrice: '60000', bestBid: '59990',
    bestAsk: '60010', midPrice: '60000', averageFillPrice: '60015', worstFillPrice: '60020',
    grossNotionalUsdt: '240.06', estimatedFeeUsdt: '0.132033', spreadBps: '3.3333', slippageBps: '2.5',
    priceBound: '60060', expectedNetQty: '0', bookObservedAt: now, bookAgeMs: 0, levelsConsumed: 2,
  },
};

test('v2 preview store persists immutable pair-scoped tickets and expires active lookup', () => {
  const store = memory();
  const previews = new V2PreviewStore(store);
  previews.save(preview);
  const loaded = new V2PreviewStore(store).get(preview.id);
  assert.deepEqual(loaded, preview);
  loaded!.quote.qty = '9';
  assert.equal(previews.get(preview.id)?.quote.qty, '0.004');
  assert.equal(previews.active('btc-primary', now + 19_999)?.id, preview.id);
  assert.equal(previews.active('btc-primary', now + 20_000), null);
  assert.throws(() => previews.get('bad'), { code: 'INVALID_PREVIEW' });
  assert.throws(() => previews.save({ ...structuredClone(preview), id: '33333333-3333-4333-8333-333333333333',
    action: 'REDUCE_SPOT' }), { code: 'CORRUPT_PREVIEW' });
});

const assignment: HedgeAssignment = {
  id: 'btc-primary', pairId: 'btc-spot-btcusdt-short', environment: 'AUTHENTICATED_DEMO', venue: 'bybit-demo',
  accountId: 'fixture', targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0',
};

class ExecutionVenue implements V2ExecutionVenue {
  submits = 0;
  failSubmit = false;
  evidenceState: OrderEvidence['state'] = 'FILLED';
  filled = '0.004';

  async repairQuote() { return { read: this.beforeRead(), quote: structuredClone(preview.quote) as ReduceShortQuote }; }
  async spotRepairQuote(): Promise<{ read: AuthenticatedHedgeRead; instrument: typeof preview.instrument; quote: ReduceSpotQuote }> {
    throw new Error('not used');
  }
  async submitAssignedReduceShort() {
    this.submits++;
    if (this.failSubmit) throw new Error('lost response');
    return 'fixture-order';
  }
  async assignedOrderEvidence(_assignment: HedgeAssignment, _link: string, _order: string | null,
    startedAt: number): Promise<OrderEvidence> {
    return {
      orderId: 'fixture-order', state: this.evidenceState, exchangeStatus: this.evidenceState === 'FILLED' ? 'Filled' : 'Cancelled',
      cumulativeQty: this.filled, terminalAt: startedAt + 20,
      fills: this.filled === '0' ? [] : [{ id: 'fill-1', qty: this.filled, price: '60000', at: startedAt + 10 }],
    };
  }
  async submitAssignedSpotReduction(): Promise<string> { throw new Error('not used'); }
  async assignedSpotOrderEvidence(): Promise<OrderEvidence> { throw new Error('not used'); }
  async readAssignedHedges(): Promise<AuthenticatedHedgeRead[]> {
    return [{ observation: { ...preview.observation, shortQty: String(0.01 - Number(this.filled)) }, instrument: preview.instrument }];
  }
  private beforeRead(): AuthenticatedHedgeRead {
    return { observation: structuredClone(preview.observation), instrument: structuredClone(preview.instrument) };
  }
}

function executionSetup(venue = new ExecutionVenue()) {
  const store = memory();
  const previews = new V2PreviewStore(store);
  previews.save(preview);
  const options = { writable: true, feeBps: '5.5', now: () => now + 100,
    uuid: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    grant: { id: 'grant-1', assignmentId: assignment.id, qty: '0.004', action: 'REDUCE_SHORT' as const } };
  return { venue, store, previews, options,
    service: new V2ExecutionService(venue, store, previews, options) };
}

test('v2 durable execution serializes duplicate confirmation and verifies fills plus fresh account state', async () => {
  const setup = executionSetup();
  const [first, duplicate] = await Promise.all([
    setup.service.confirm(preview.id, assignment), setup.service.confirm(preview.id, assignment),
  ]);
  assert.equal(setup.venue.submits, 1);
  assert.equal(first.state, 'VERIFIED');
  assert.equal(duplicate.state, 'VERIFIED');
  assert.equal(first.afterRisk?.state, 'BALANCED');
  assert.equal(setup.service.list().length, 1);
});

test('v2 ambiguous submission survives restart and reconciles without resubmission', async () => {
  const setup = executionSetup();
  setup.venue.failSubmit = true;
  const uncertain = await setup.service.confirm(preview.id, assignment);
  assert.equal(uncertain.state, 'UNKNOWN_OUTCOME');
  setup.venue.failSubmit = false;
  const restarted = new V2ExecutionService(setup.venue, setup.store, setup.previews, setup.options);
  const recovered = await restarted.reconcile(preview.id);
  assert.equal(recovered.state, 'VERIFIED');
  assert.equal(setup.venue.submits, 1);
});

test('v2 terminal partial fill preserves verified residual without automatic follow-up', async () => {
  const venue = new ExecutionVenue();
  venue.evidenceState = 'CANCELLED';
  venue.filled = '0.002';
  const setup = executionSetup(venue);
  const result = await setup.service.confirm(preview.id, assignment);
  assert.equal(result.state, 'RESIDUAL_EXPOSURE');
  assert.equal(result.afterRisk?.targetMismatchQty, '0.002');
  assert.equal(venue.submits, 1);
});

test('v2 changed preflight and mismatched grant fail before durable intent or submission', async () => {
  class ChangedVenue extends ExecutionVenue {
    changed = true;
    override async repairQuote() {
      const result = await super.repairQuote();
      if (this.changed) result.read.observation.shortQty = '0.011';
      return result;
    }
  }
  const changedVenue = new ChangedVenue();
  const setup = executionSetup(changedVenue);
  await assert.rejects(setup.service.confirm(preview.id, assignment), { code: 'CHANGED_SNAPSHOT' });
  assert.equal(changedVenue.submits, 0);
  assert.equal(setup.service.get(preview.id), null);
  changedVenue.changed = false;
  assert.equal((await setup.service.confirm(preview.id, assignment)).state, 'VERIFIED');
  assert.equal(changedVenue.submits, 1);

  const denied = executionSetup();
  const wrongGrant = new V2ExecutionService(denied.venue, denied.store, denied.previews, {
    ...denied.options, grant: { ...denied.options.grant, action: 'REDUCE_SPOT' },
  });
  await assert.rejects(wrongGrant.confirm(preview.id, assignment), { code: 'DEMO_GRANT_MISMATCH' });
  assert.equal(denied.venue.submits, 0);
});

test('v2 failed intent persistence prevents a write and does not consume recoverability', async () => {
  const venue = new ExecutionVenue();
  const base = memory();
  const previews = new V2PreviewStore(base);
  previews.save(preview);
  const failing: KeyValueStore = {
    get: key => base.get(key),
    set: (key, value) => {
      if (key === 'v2-execution-journal') throw new Error('disk unavailable');
      base.set(key, value);
    },
  };
  const service = new V2ExecutionService(venue, failing, previews, {
    writable: true, feeBps: '5.5', now: () => now + 100,
    grant: { id: 'durability-grant', assignmentId: assignment.id, qty: '0.004', action: 'REDUCE_SHORT' },
  });
  await assert.rejects(service.confirm(preview.id, assignment), /disk unavailable/);
  assert.equal(venue.submits, 0);
  assert.equal(base.get('v2-execution-journal'), null);
});

test('v2 unavailable evidence and identity conflicts retain the global account lock without resubmission', async () => {
  class EvidenceVenue extends ExecutionVenue {
    unavailable = true;
    conflict = false;
    override async assignedOrderEvidence(a: HedgeAssignment, link: string, order: string | null, startedAt: number) {
      if (this.unavailable) throw new Error('venue unavailable');
      const evidence = await super.assignedOrderEvidence(a, link, order, startedAt);
      if (this.conflict) evidence.orderId = 'different-order';
      return evidence;
    }
  }
  const venue = new EvidenceVenue();
  const setup = executionSetup(venue);
  const pending = await setup.service.confirm(preview.id, assignment);
  assert.equal(pending.state, 'VERIFYING');
  assert.equal(venue.submits, 1);
  const second = { ...structuredClone(preview), id: '44444444-4444-4444-8444-444444444444' };
  setup.previews.save(second);
  await assert.rejects(setup.service.confirm(second.id, assignment), { code: 'UNKNOWN_OUTCOME' });
  venue.unavailable = false;
  venue.conflict = true;
  const conflict = await setup.service.reconcile(preview.id);
  assert.equal(conflict.state, 'VERIFYING');
  assert.match(conflict.note, /identity conflict/i);
  assert.equal(venue.submits, 1);
  venue.conflict = false;
  assert.equal((await setup.service.reconcile(preview.id)).state, 'VERIFIED');
  assert.equal(venue.submits, 1);
});

test('v2 rejects fill evidence outside the approved absolute price and labels every terminal partial', async () => {
  class UnsafePriceVenue extends ExecutionVenue {
    override async assignedOrderEvidence(a: HedgeAssignment, link: string, order: string | null, startedAt: number) {
      const evidence = await super.assignedOrderEvidence(a, link, order, startedAt);
      evidence.fills[0]!.price = '70000';
      return evidence;
    }
  }
  const unsafe = executionSetup(new UnsafePriceVenue());
  const unresolved = await unsafe.service.confirm(preview.id, assignment);
  assert.equal(unresolved.state, 'VERIFYING');
  assert.match(unresolved.note, /conflicting fill/i);

  const partialVenue = new ExecutionVenue();
  partialVenue.evidenceState = 'CANCELLED';
  partialVenue.filled = '0.002';
  const partial = executionSetup(partialVenue);
  const tolerantAssignment = { ...assignment, toleranceQty: '0.003', driftThresholdQty: '0' };
  const result = await partial.service.confirm(preview.id, tolerantAssignment);
  assert.equal(result.afterRisk?.state, 'BALANCED');
  assert.equal(result.state, 'RESIDUAL_EXPOSURE');
  assert.equal(partialVenue.submits, 1);
});

test('V2 approval rejects stale signed preflight even when the quote still matches', async () => {
  class UnreadyVenue extends ExecutionVenue {
    override async repairQuote() {
      const result = await super.repairQuote();
      result.read.observation.spotObservedAt = now - 11_000;
      return result;
    }
  }
  const venue = new UnreadyVenue();
  const setup = executionSetup(venue);
  await assert.rejects(setup.service.confirm(preview.id, assignment), { code: 'STALE_DATA' });
  assert.equal(venue.submits, 0);
  assert.deepEqual(setup.service.list(), []);
});

test('v2 spot execution requires a distinct grant and verifies wallet decrease without changing the short', async () => {
  const spotPreview: V2RepairPreview = {
    ...structuredClone(preview), id: '22222222-2222-4222-8222-222222222222', action: 'REDUCE_SPOT',
    observation: { ...preview.observation, spotQty: '0.010', shortQty: '0.006' },
    risk: { ...preview.risk, state: 'SPOT_EXCESS', netQuantity: '0.004', netUsdt: '240',
      targetShortQty: '0.01', targetMismatchQty: '-0.004', spotQty: '0.01', shortQty: '0.006' },
    quote: {
      symbol: 'BTCUSDT', side: 'Sell', inventoryOnly: true, qty: '0.004', reservedSpotQty: '0.005',
      expectedSpotQty: '0.006', bestBid: '59990', bestAsk: '60010', averageFillPrice: '59990',
      worstFillPrice: '59990', grossNotionalUsdt: '239.96', estimatedFeeUsdt: '0.131978',
      spreadBps: '3.3333', slippageBps: '1.6667', priceFloor: '59940', expectedNetQty: '0',
      bookObservedAt: now, bookAgeMs: 0, levelsConsumed: 1,
    },
  };
  class SpotVenue extends ExecutionVenue {
    connected = false;
    override async spotRepairQuote() {
      const observation: AuthenticatedHedgeRead['observation'] = { ...spotPreview.observation,
        connection: this.connected ? 'FRESH' : 'OFFLINE' };
      return { read: { observation, instrument: spotPreview.instrument },
        instrument: spotPreview.instrument, quote: spotPreview.quote as ReduceSpotQuote };
    }
    override async submitAssignedSpotReduction(): Promise<string> { this.submits++; return 'spot-order'; }
    override async assignedSpotOrderEvidence(_a?: HedgeAssignment, _l?: string, _o?: string | null,
      startedAt = now): Promise<OrderEvidence> {
      return { orderId: 'spot-order', state: 'FILLED', exchangeStatus: 'Filled', cumulativeQty: '0.004',
        terminalAt: startedAt + 20, fills: [{ id: 'spot-fill', qty: '0.004', price: '59990', at: startedAt + 10 }] };
    }
    override async readAssignedHedges(): Promise<AuthenticatedHedgeRead[]> {
      return [{ observation: { ...spotPreview.observation, spotQty: '0.006' }, instrument: spotPreview.instrument }];
    }
  }
  const venue = new SpotVenue();
  const store = memory();
  const previews = new V2PreviewStore(store);
  previews.save(spotPreview);
  const service = new V2ExecutionService(venue, store, previews, {
    writable: true, feeBps: '5.5', now: () => now + 100, uuid: () => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    grant: { id: 'spot-grant', assignmentId: assignment.id, qty: '0.004', action: 'REDUCE_SPOT' },
  });
  await assert.rejects(service.confirm(spotPreview.id, assignment), { code: 'STALE_DATA' });
  assert.equal(venue.submits, 0);
  assert.deepEqual(service.list(), []);
  venue.connected = true;
  const result = await service.confirm(spotPreview.id, assignment);
  assert.equal(result.state, 'VERIFIED');
  assert.equal(result.after?.spotQty, '0.006');
  assert.equal(result.after?.shortQty, '0.006');
  assert.equal(venue.submits, 1);
});
