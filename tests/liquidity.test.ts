import assert from 'node:assert/strict';
import test from 'node:test';
import { quoteReduceShort, quoteReduceSpot } from '../shared/liquidity.ts';
import type { OrderBook } from '../shared/liquidity.ts';
import { D } from '../shared/hedge.ts';

const now = 3_000_000;
const instrument = { step: '0.001', minQty: '0.001', maxMarketQty: '10', minNotional: '5', trading: true };
const book: OrderBook = {
  symbol: 'BTCUSDT', observedAt: now - 250,
  bids: [{ price: '59990', qty: '1' }, { price: '59980', qty: '2' }],
  asks: [{ price: '60010', qty: '0.002' }, { price: '60020', qty: '0.004' }],
};
const bounds = { maxBookAgeMs: 2_000, maxSlippageBps: '10', maxFeeBps: '10', maxNotionalUsdt: '500' };

test('v2 repair quote walks fresh asks and exposes fee, spread, slippage and remaining exposure', () => {
  const quote = quoteReduceShort({
    symbol: 'BTCUSDT', qty: '0.004', beforeNetQty: '-0.004', referencePrice: '60000', feeBps: '5.5',
    instrument, book, bounds, now,
  });
  assert.equal(quote.averageFillPrice, '60015');
  assert.equal(quote.worstFillPrice, '60020');
  assert.equal(quote.grossNotionalUsdt, '240.06');
  assert.equal(quote.estimatedFeeUsdt, '0.132033');
  assert.equal(quote.expectedNetQty, '0');
  assert.equal(quote.levelsConsumed, 2);
  assert.equal(quote.bookAgeMs, 250);
  assert.equal(quote.reduceOnly, true);
});

test('v2 repair quote fails closed on stale, crossed, unsorted and shallow books', () => {
  const base = { symbol: 'BTCUSDT', qty: '0.004', beforeNetQty: '-0.004', referencePrice: '60000',
    feeBps: '5', instrument, bounds, now };
  assert.throws(() => quoteReduceShort({ ...base, book: { ...book, observedAt: now - 2_001 } }), { code: 'STALE_BOOK' });
  assert.throws(() => quoteReduceShort({ ...base, book: { ...book, bids: [{ price: '60010', qty: '1' }] } }),
    { code: 'CROSSED_BOOK' });
  assert.throws(() => quoteReduceShort({ ...base, book: { ...book, asks: [...book.asks].reverse() } }),
    { code: 'INVALID_BOOK' });
  assert.throws(() => quoteReduceShort({ ...base, book: { ...book, asks: [{ price: '60010', qty: '0.001' }] } }),
    { code: 'INSUFFICIENT_DEPTH' });
});

test('v2 repair quote enforces precision, fees, price and notional bounds', () => {
  const base = { symbol: 'BTCUSDT', qty: '0.004', beforeNetQty: '-0.004', referencePrice: '60000',
    feeBps: '5', instrument, book, bounds, now };
  assert.throws(() => quoteReduceShort({ ...base, qty: '0.0045' }), { code: 'QUANTITY_LIMIT' });
  assert.throws(() => quoteReduceShort({ ...base, feeBps: '11' }), { code: 'FEE_BOUND' });
  assert.throws(() => quoteReduceShort({ ...base, referencePrice: '59000' }), { code: 'PRICE_DIVERGENCE' });
  assert.throws(() => quoteReduceShort({ ...base, bounds: { ...bounds, maxNotionalUsdt: '200' } }),
    { code: 'NOTIONAL_BOUND' });
  assert.throws(() => quoteReduceShort({ ...base, beforeNetQty: '-0.002' }), { code: 'INVALID_REPAIR' });
});

test('v2 spot reduction walks bids while preserving reserved owned inventory', () => {
  const quote = quoteReduceSpot({
    symbol: 'BTCUSDT', spotQty: '0.010', shortQty: '0.006', targetRatio: '1', reservedSpotQty: '0.005',
    referencePrice: '60000', feeBps: '5.5', instrument, book, bounds, now,
  });
  assert.equal(quote.qty, '0.004');
  assert.equal(quote.expectedSpotQty, '0.006');
  assert.equal(quote.averageFillPrice, '59990');
  assert.equal(quote.inventoryOnly, true);
  assert.equal(quote.expectedNetQty, '0');
  assert.throws(() => quoteReduceSpot({
    symbol: 'BTCUSDT', spotQty: '0.010', shortQty: '0.006', targetRatio: '1', reservedSpotQty: '0.008',
    referencePrice: '60000', feeBps: '5.5', instrument, book, bounds, now,
  }), { code: 'INVENTORY_BOUND' });
});

test('bounded quotes preserve inventory and never loosen absolute price limits across generated cases', () => {
  let seed = 0x5eed1234;
  const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0x1_0000_0000);
  const constrained = { ...instrument, priceStep: '0.1' };
  for (let index = 0; index < 500; index++) {
    const units = 1 + Math.floor(next() * 50);
    const qty = new D(units).times(constrained.step).toFixed(3);
    const mid = new D(1_000 + Math.floor(next() * 99_000));
    const spread = new D(0.2 + Math.floor(next() * 10) / 10);
    const bid = mid.minus(spread.div(2));
    const ask = mid.plus(spread.div(2));
    const generated: OrderBook = {
      symbol: 'BTCUSDT', observedAt: now,
      bids: [{ price: bid.toFixed(), qty: '100' }], asks: [{ price: ask.toFixed(), qty: '100' }],
    };
    const generatedBounds = { ...bounds, maxSlippageBps: '100', maxNotionalUsdt: '10000000' };
    const shortQuote = quoteReduceShort({ symbol: 'BTCUSDT', qty, beforeNetQty: `-${qty}`,
      referencePrice: mid.toFixed(), feeBps: '5', instrument: constrained, book: generated, bounds: generatedBounds, now });
    assert.equal(new D(shortQuote.priceBound).mod(constrained.priceStep).isZero(), true);
    assert.equal(new D(shortQuote.worstFillPrice).lte(shortQuote.priceBound), true);
    assert.equal(new D(shortQuote.expectedNetQty).isZero(), true);

    const reserve = new D(Math.floor(next() * 5)).times(constrained.step);
    const short = new D(0.05);
    const spot = short.plus(qty);
    const spotQuote = quoteReduceSpot({ symbol: 'BTCUSDT', spotQty: spot.toFixed(), shortQty: short.toFixed(),
      targetRatio: '1', reservedSpotQty: D.min(reserve, short).toFixed(), referencePrice: mid.toFixed(), feeBps: '5',
      instrument: constrained, book: generated, bounds: generatedBounds, now });
    assert.equal(new D(spotQuote.priceFloor).mod(constrained.priceStep).isZero(), true);
    assert.equal(new D(spotQuote.worstFillPrice).gte(spotQuote.priceFloor), true);
    assert.equal(new D(spotQuote.expectedSpotQty).gte(spotQuote.reservedSpotQty), true);
    assert.equal(new D(spotQuote.qty).lte(spot), true);
  }
});
