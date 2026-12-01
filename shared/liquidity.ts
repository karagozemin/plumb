import { D, decimal, positive } from './hedge.ts';
import type { Instrument } from './types.ts';
import { PlumbError } from './types.ts';

export interface BookLevel {
  price: string;
  qty: string;
}

export interface OrderBook {
  symbol: string;
  observedAt: number;
  bids: readonly BookLevel[];
  asks: readonly BookLevel[];
}

export interface ExecutionBounds {
  maxBookAgeMs: number;
  maxSlippageBps: string;
  maxFeeBps: string;
  maxNotionalUsdt: string;
}

export interface ReduceShortQuote {
  symbol: string;
  side: 'Buy';
  reduceOnly: true;
  qty: string;
  referencePrice: string;
  bestBid: string;
  bestAsk: string;
  midPrice: string;
  averageFillPrice: string;
  worstFillPrice: string;
  grossNotionalUsdt: string;
  estimatedFeeUsdt: string;
  spreadBps: string;
  slippageBps: string;
  priceBound: string;
  expectedNetQty: string;
  bookObservedAt: number;
  bookAgeMs: number;
  levelsConsumed: number;
}

export interface ReduceSpotQuote {
  symbol: string;
  side: 'Sell';
  inventoryOnly: true;
  qty: string;
  reservedSpotQty: string;
  expectedSpotQty: string;
  bestBid: string;
  bestAsk: string;
  averageFillPrice: string;
  worstFillPrice: string;
  grossNotionalUsdt: string;
  estimatedFeeUsdt: string;
  spreadBps: string;
  slippageBps: string;
  priceFloor: string;
  expectedNetQty: string;
  bookObservedAt: number;
  bookAgeMs: number;
  levelsConsumed: number;
}

function bps(value: unknown, label: string): string {
  const result = decimal(value);
  if (new D(result).gt(10_000)) throw new PlumbError('INVALID_BOUND', `${label} must be between 0 and 10,000 bps.`);
  return result;
}

function normalizedLevels(levels: readonly BookLevel[], side: 'bid' | 'ask'): { price: InstanceType<typeof D>; qty: InstanceType<typeof D> }[] {
  if (!levels.length || levels.length > 500) throw new PlumbError('INVALID_BOOK', 'Order-book depth is missing or outside the supported range.', 502);
  const result = levels.map(level => ({ price: new D(positive(level.price)), qty: new D(positive(level.qty)) }));
  for (let index = 1; index < result.length; index++) {
    const previous = result[index - 1]!;
    const current = result[index]!;
    if ((side === 'ask' && current.price.lt(previous.price)) || (side === 'bid' && current.price.gt(previous.price))) {
      throw new PlumbError('INVALID_BOOK', 'Order-book levels are not correctly sorted.', 502);
    }
  }
  return result;
}

export function quoteReduceShort(input: {
  symbol: string;
  qty: string;
  beforeNetQty: string;
  referencePrice: string;
  feeBps: string;
  instrument: Instrument;
  book: OrderBook;
  bounds: ExecutionBounds;
  now?: number;
}): ReduceShortQuote {
  const now = input.now ?? Date.now();
  if (!/^[A-Z0-9-]{3,32}$/.test(input.symbol) || input.book.symbol !== input.symbol) {
    throw new PlumbError('SOURCE_MISMATCH', 'The order book does not belong to the repair instrument.');
  }
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(input.book.observedAt) ||
      !Number.isSafeInteger(input.bounds.maxBookAgeMs) || input.bounds.maxBookAgeMs < 0 ||
      input.book.observedAt <= 0 || now < input.book.observedAt || now - input.book.observedAt > input.bounds.maxBookAgeMs) {
    throw new PlumbError('STALE_BOOK', 'A fresh order book is required for a repair quote.');
  }
  const qty = new D(positive(input.qty));
  const step = new D(positive(input.instrument.step));
  if (!input.instrument.trading || qty.lt(positive(input.instrument.minQty)) ||
      qty.gt(positive(input.instrument.maxMarketQty)) || !qty.mod(step).isZero()) {
    throw new PlumbError('QUANTITY_LIMIT', 'The repair quantity does not satisfy current instrument constraints.');
  }
  const feeBps = new D(bps(input.feeBps, 'Fee rate'));
  const maxFeeBps = new D(bps(input.bounds.maxFeeBps, 'Maximum fee'));
  const maxSlippageBps = new D(bps(input.bounds.maxSlippageBps, 'Maximum slippage'));
  if (feeBps.gt(maxFeeBps)) throw new PlumbError('FEE_BOUND', 'The estimated fee rate exceeds the configured bound.');

  const bids = normalizedLevels(input.book.bids, 'bid');
  const asks = normalizedLevels(input.book.asks, 'ask');
  const bestBid = bids[0]!.price;
  const bestAsk = asks[0]!.price;
  if (bestBid.gte(bestAsk)) throw new PlumbError('CROSSED_BOOK', 'The order book is crossed or incoherent.', 502);
  const mid = bestBid.plus(bestAsk).div(2);
  const reference = new D(positive(input.referencePrice));
  const referenceGapBps = mid.minus(reference).abs().div(reference).times(10_000);
  if (referenceGapBps.gt(maxSlippageBps)) {
    throw new PlumbError('PRICE_DIVERGENCE', 'The fresh order book has moved outside the configured reference bound.');
  }

  let remaining = qty;
  let gross = new D(0);
  let worst = bestAsk;
  let levelsConsumed = 0;
  for (const level of asks) {
    if (remaining.isZero()) break;
    const take = D.min(remaining, level.qty);
    if (take.isPositive()) {
      gross = gross.plus(take.times(level.price));
      remaining = remaining.minus(take);
      worst = level.price;
      levelsConsumed++;
    }
  }
  if (!remaining.isZero()) throw new PlumbError('INSUFFICIENT_DEPTH', 'Visible ask depth cannot fill the repair quantity within the snapshot.');
  const average = gross.div(qty);
  const spreadBps = bestAsk.minus(bestBid).div(mid).times(10_000);
  const slippageBps = average.minus(mid).div(mid).times(10_000);
  const rawPriceBound = mid.times(new D(1).plus(maxSlippageBps.div(10_000)));
  const priceStep = new D(positive(input.instrument.priceStep ?? '0.000000000000000001'));
  const priceBound = rawPriceBound.div(priceStep).floor().times(priceStep);
  if (slippageBps.gt(maxSlippageBps) || worst.gt(priceBound)) {
    throw new PlumbError('SLIPPAGE_BOUND', 'Visible depth exceeds the configured execution-price bound.');
  }
  const maxNotional = new D(positive(input.bounds.maxNotionalUsdt));
  if (gross.gt(maxNotional)) throw new PlumbError('NOTIONAL_BOUND', 'The repair quote exceeds the configured notional bound.');
  if (gross.lt(positive(input.instrument.minNotional))) {
    throw new PlumbError('BELOW_MINIMUM', 'The repair quote is below the venue minimum notional.');
  }
  const beforeNet = new D(decimal(input.beforeNetQty, true));
  if (!beforeNet.isNegative() || qty.gt(beforeNet.abs())) {
    throw new PlumbError('INVALID_REPAIR', 'A reduce-short quote must improve a net-short exposure without crossing through zero.');
  }
  return {
    symbol: input.symbol,
    side: 'Buy',
    reduceOnly: true,
    qty: qty.toFixed(),
    referencePrice: reference.toFixed(),
    bestBid: bestBid.toFixed(),
    bestAsk: bestAsk.toFixed(),
    midPrice: mid.toFixed(),
    averageFillPrice: average.toFixed(),
    worstFillPrice: worst.toFixed(),
    grossNotionalUsdt: gross.toFixed(),
    estimatedFeeUsdt: gross.times(feeBps).div(10_000).toFixed(),
    spreadBps: spreadBps.toFixed(4),
    slippageBps: slippageBps.toFixed(4),
    priceBound: priceBound.toFixed(),
    expectedNetQty: beforeNet.plus(qty).toFixed(),
    bookObservedAt: input.book.observedAt,
    bookAgeMs: now - input.book.observedAt,
    levelsConsumed,
  };
}

export function quoteReduceSpot(input: {
  symbol: string;
  spotQty: string;
  shortQty: string;
  targetRatio: string;
  reservedSpotQty: string;
  referencePrice: string;
  feeBps: string;
  instrument: Instrument;
  book: OrderBook;
  bounds: ExecutionBounds;
  now?: number;
}): ReduceSpotQuote {
  const now = input.now ?? Date.now();
  if (input.book.symbol !== input.symbol || !Number.isSafeInteger(now) || !Number.isSafeInteger(input.book.observedAt) ||
      !Number.isSafeInteger(input.bounds.maxBookAgeMs) || input.bounds.maxBookAgeMs < 0 || now < input.book.observedAt ||
      now - input.book.observedAt > input.bounds.maxBookAgeMs) throw new PlumbError('STALE_BOOK', 'A fresh matching spot book is required.');
  const spot = new D(decimal(input.spotQty));
  const short = new D(decimal(input.shortQty));
  const ratio = new D(positive(input.targetRatio));
  const reserved = new D(decimal(input.reservedSpotQty));
  const step = new D(positive(input.instrument.step));
  const desiredSpot = short.div(ratio);
  const raw = spot.minus(desiredSpot);
  if (raw.lte(0)) throw new PlumbError('NO_REPAIR', 'This assignment has no excess spot inventory.');
  const qty = raw.div(step).floor().times(step);
  const expectedSpot = spot.minus(qty);
  if (!input.instrument.trading || qty.isZero() || qty.lt(input.instrument.minQty) || qty.gt(input.instrument.maxMarketQty) ||
      expectedSpot.lt(reserved) || qty.gt(spot)) {
    throw new PlumbError('INVENTORY_BOUND', 'The spot reduction violates precision, inventory or reserved-balance limits.');
  }
  const feeBps = new D(bps(input.feeBps, 'Fee rate'));
  const maxFeeBps = new D(bps(input.bounds.maxFeeBps, 'Maximum fee'));
  const maxSlippageBps = new D(bps(input.bounds.maxSlippageBps, 'Maximum slippage'));
  if (feeBps.gt(maxFeeBps)) throw new PlumbError('FEE_BOUND', 'The estimated fee rate exceeds the configured bound.');
  const bids = normalizedLevels(input.book.bids, 'bid');
  const asks = normalizedLevels(input.book.asks, 'ask');
  const bestBid = bids[0]!.price;
  const bestAsk = asks[0]!.price;
  if (bestBid.gte(bestAsk)) throw new PlumbError('CROSSED_BOOK', 'The spot book is crossed or incoherent.', 502);
  const mid = bestBid.plus(bestAsk).div(2);
  const reference = new D(positive(input.referencePrice));
  if (mid.minus(reference).abs().div(reference).times(10_000).gt(maxSlippageBps)) {
    throw new PlumbError('PRICE_DIVERGENCE', 'The spot book moved outside the configured reference bound.');
  }
  let remaining = qty;
  let gross = new D(0);
  let worst = bestBid;
  let levelsConsumed = 0;
  for (const level of bids) {
    if (remaining.isZero()) break;
    const take = D.min(remaining, level.qty);
    gross = gross.plus(take.times(level.price));
    remaining = remaining.minus(take);
    worst = level.price;
    levelsConsumed++;
  }
  if (!remaining.isZero()) throw new PlumbError('INSUFFICIENT_DEPTH', 'Visible bid depth cannot fill the inventory reduction.');
  const average = gross.div(qty);
  const spreadBps = bestAsk.minus(bestBid).div(mid).times(10_000);
  const slippageBps = mid.minus(average).div(mid).times(10_000);
  const rawPriceFloor = mid.times(new D(1).minus(maxSlippageBps.div(10_000)));
  const priceStep = new D(positive(input.instrument.priceStep ?? '0.000000000000000001'));
  const priceFloor = rawPriceFloor.div(priceStep).ceil().times(priceStep);
  if (slippageBps.gt(maxSlippageBps) || worst.lt(priceFloor)) {
    throw new PlumbError('SLIPPAGE_BOUND', 'Visible bid depth exceeds the configured execution-price bound.');
  }
  if (gross.gt(positive(input.bounds.maxNotionalUsdt))) throw new PlumbError('NOTIONAL_BOUND', 'The spot reduction exceeds the configured notional bound.');
  if (gross.lt(positive(input.instrument.minNotional))) throw new PlumbError('BELOW_MINIMUM', 'The spot reduction is below minimum notional.');
  return {
    symbol: input.symbol, side: 'Sell', inventoryOnly: true, qty: qty.toFixed(), reservedSpotQty: reserved.toFixed(),
    expectedSpotQty: expectedSpot.toFixed(), bestBid: bestBid.toFixed(), bestAsk: bestAsk.toFixed(),
    averageFillPrice: average.toFixed(), worstFillPrice: worst.toFixed(), grossNotionalUsdt: gross.toFixed(),
    estimatedFeeUsdt: gross.times(feeBps).div(10_000).toFixed(), spreadBps: spreadBps.toFixed(4),
    slippageBps: slippageBps.toFixed(4), priceFloor: priceFloor.toFixed(), expectedNetQty: expectedSpot.minus(short).toFixed(),
    bookObservedAt: input.book.observedAt, bookAgeMs: now - input.book.observedAt, levelsConsumed,
  };
}
