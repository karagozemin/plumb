import assert from 'node:assert/strict';
import test from 'node:test';
import { V2PreviewStore } from '../shared/v2-repair.ts';
import type { V2RepairPreview } from '../shared/v2-repair.ts';
import { memory } from './fixtures.ts';

const now = 4_000_000;
const preview: V2RepairPreview = {
  id: '11111111-1111-4111-8111-111111111111', assignmentId: 'btc-primary',
  pairId: 'btc-spot-btcusdt-short', environment: 'AUTHENTICATED_DEMO', createdAt: now, expiresAt: now + 20_000,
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
