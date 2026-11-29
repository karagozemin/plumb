import { Decimal } from 'decimal.js';
import { PlumbError, SKEW_MS, STALE_MS } from './types.ts';
import type { FinancialState, Plan, Risk, Snapshot } from './types.ts';

export const D = Decimal.clone({ precision: 80, toExpNeg: -100, toExpPos: 100 });
export const SLIPPAGE = '0.005';

export function decimal(value: unknown, signed = false): string {
  const pattern = signed ? /^-?\d{1,17}(?:\.\d{1,18})?$/ : /^\d{1,17}(?:\.\d{1,18})?$/;
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new PlumbError('MALFORMED_DATA', 'A required exchange quantity is invalid.', 502);
  }
  return new D(value).toFixed();
}

export function positive(value: unknown): string {
  const result = decimal(value);
  if (new D(result).isZero()) throw new PlumbError('MALFORMED_DATA', 'A required exchange amount is zero.', 502);
  return result;
}

export function blankRisk(state: 'UNKNOWN' | 'UNSUPPORTED' = 'UNKNOWN'): Risk {
  return { state, netBtc: null, netUsdt: null, grossUsdt: null, matchedPct: null, mismatchPct: null, stressUsdt: null };
}

export function isFresh(s: Snapshot, now: number): boolean {
  const observations = [s.spotObservedAt, s.perpObservedAt, s.priceObservedAt, s.ordersObservedAt, s.accountObservedAt, s.instrumentObservedAt];
  const oldest = Math.min(...observations);
  const newest = Math.max(...observations);
  return observations.every(Number.isSafeInteger) && oldest > 0 && newest === s.observedAt
    && now >= newest && now - oldest <= STALE_MS && newest - oldest <= SKEW_MS;
}

export function measure(s: Snapshot, tolerance: string): Risk {
  const spot = new D(decimal(s.spotQty));
  const short = new D(decimal(s.shortQty));
  const price = new D(positive(s.refPrice));
  const net = spot.minus(short);
  const notional = net.times(price);
  const max = D.max(spot, short);
  const match = max.isZero() ? null : D.min(spot, short).times(100).div(max);
  const state: FinancialState = !match ? 'FLAT' : net.abs().lte(tolerance) ? 'BALANCED'
    : net.isNegative() ? 'SHORT_EXCESS' : 'SPOT_EXCESS';

  return {
    state,
    netBtc: net.toFixed(),
    netUsdt: notional.toFixed(),
    grossUsdt: spot.plus(short).times(price).toFixed(),
    matchedPct: match?.toFixed(6) ?? null,
    mismatchPct: match ? new D(100).minus(match).toFixed(6) : null,
    stressUsdt: notional.abs().times('0.05').negated().toFixed(),
  };
}

export function planRepair(s: Snapshot, tolerance: string, cap: string): Plan {
  const risk = measure(s, tolerance);
  if (s.liabilities.length || !s.instrument.trading) {
    throw new PlumbError('UNSUPPORTED_ACCOUNT', 'The account or instrument is outside this repair model.');
  }
  if (s.openOrders.length) throw new PlumbError('CONFLICTING_ORDER', 'Resolve open BTC-related orders before repair.');
  if (risk.state !== 'SHORT_EXCESS') {
    throw new PlumbError('NO_REPAIR', risk.state === 'SPOT_EXCESS' ? 'Spot excess is monitored only.' : 'No short reduction is needed.');
  }
  const net = new D(risk.netBtc!);
  const step = new D(positive(s.instrument.step));
  const quantity = net.abs().div(step).floor().times(step);
  const remainder = net.plus(quantity);
  if (quantity.isZero() || quantity.lt(s.instrument.minQty) ||
      quantity.times(D.min(s.refPrice, s.askPrice)).times(new D(1).minus(SLIPPAGE)).lt(s.instrument.minNotional)) {
    throw new PlumbError('BELOW_MINIMUM', 'The remaining BTC mismatch is below the executable minimum.');
  }
  if (quantity.gt(s.instrument.maxMarketQty) || quantity.gt(s.shortQty) || remainder.abs().gte(net.abs())) {
    throw new PlumbError('QUANTITY_LIMIT', 'The exact repair quantity exceeds the supported order limit.');
  }
  const conservativePrice = D.max(s.refPrice, s.askPrice).times(new D(1).plus(SLIPPAGE));
  if (quantity.times(conservativePrice).gt(cap)) throw new PlumbError('ABOVE_CAP', 'The repair exceeds the configured USDT cap.');
  return {
    qty: quantity.toFixed(step.decimalPlaces()),
    expectedNetBtc: remainder.toFixed(),
    expectedNetUsdt: remainder.times(s.refPrice).toFixed(),
    estimatedOrderUsdt: quantity.times(s.refPrice).toFixed(),
  };
}

export function acceptableDrift(previous: string, current: string): boolean {
  return new D(current).minus(previous).abs().lte(new D(previous).times(SLIPPAGE));
}
