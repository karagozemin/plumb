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
    assignmentId: 'btc-primary', pairId: 'btc-spot-btcusdt-short', asset: 'BTC', environment: 'AUTHENTICATED_DEMO',
    connection: 'FRESH', state: 'SHORT_EXCESS', netQuantity: '-0.004', netUsdt: '-240', targetShortQty: '0.006',
    targetMismatchQty: '0.004', matchedPct: '60', mismatchPct: '40', drifted: true, observedAt: now, ageMs: 0,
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
    override async spotRepairQuote() {
      return { read: { observation: spotPreview.observation, instrument: spotPreview.instrument },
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
  const result = await service.confirm(spotPreview.id, assignment);
  assert.equal(result.state, 'VERIFIED');
  assert.equal(result.after?.spotQty, '0.006');
  assert.equal(result.after?.shortQty, '0.006');
  assert.equal(venue.submits, 1);
});
