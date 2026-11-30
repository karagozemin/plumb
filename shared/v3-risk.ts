import { D, decimal, positive } from './hedge.ts';
import { PlumbError } from './types.ts';
import { assertV3ObservationSkew } from './v3-registry.ts';
import type { V3HedgeRelationship } from './v3-registry.ts';

export interface V3MarketPoint {
  price: string;
  observedAt: number;
  source: string;
}

export interface V3FundingObservation {
  rate: string;
  intervalHours: number | null;
  nextFundingAt: number | null;
  observedAt: number;
  source: string;
  kind: 'CURRENT' | 'ESTIMATED_NEXT' | 'HISTORICAL';
}

export interface V3LiquidationObservation {
  liquidationPrice: string | null;
  markPrice: string;
  observedAt: number;
  source: string;
  marginMode: 'ISOLATED' | 'CROSS' | 'PORTFOLIO';
}

export interface V3RiskInput {
  relationship: V3HedgeRelationship;
  spotQty: string;
  shortQty: string;
  spotObservedAt: number;
  shortObservedAt: number;
  spotPrice: V3MarketPoint;
  perpetualPrice: V3MarketPoint;
  funding?: V3FundingObservation | null;
  liquidation?: V3LiquidationObservation | null;
}

export interface V3VenueRiskObservation {
  spotPrice: V3MarketPoint;
  perpetualPrice: V3MarketPoint;
  funding: V3FundingObservation | null;
  liquidation: V3LiquidationObservation | null;
}

export interface V3RiskReport {
  relationshipId: string;
  asset: string;
  observedAt: number;
  directional: {
    netBase: string;
    netQuote: string;
    targetShortBase: string;
    mismatchBase: string;
    matchPct: string | null;
  };
  basis: { status: 'AVAILABLE' | 'UNAVAILABLE'; absoluteQuote: string | null; pct: string | null; reason: string | null };
  funding: { status: 'AVAILABLE' | 'UNAVAILABLE'; rate: string | null; intervalHours: number | null;
    estimatedPaymentQuote: string | null; kind: V3FundingObservation['kind'] | null; reason: string | null };
  liquidation: { status: 'AVAILABLE' | 'UNAVAILABLE'; distancePct: string | null;
    marginMode: V3LiquidationObservation['marginMode'] | null; reason: string | null };
  stresses: Array<{ shockPct: string; directionalPnlQuote: string }>;
  reasons: string[];
}

export interface V3RiskPayload {
  generatedAt: number;
  reports: V3RiskReport[];
  unavailable: Array<{ assignmentId: string; reason: string }>;
}

export interface V3RiskOptions {
  now: number;
  maxAgeMs: number;
  shockPcts: readonly string[];
}

function unavailable(reason: string) {
  return { status: 'UNAVAILABLE' as const, reason };
}

export function evaluateV3Risk(input: V3RiskInput, options: V3RiskOptions): V3RiskReport {
  const { relationship } = input;
  const requiredTimes = [input.spotObservedAt, input.shortObservedAt, input.spotPrice.observedAt,
    input.perpetualPrice.observedAt];
  const observedAt = assertV3ObservationSkew(requiredTimes, relationship.maxTimestampSkewMs, options.now, options.maxAgeMs);
  const spot = new D(decimal(input.spotQty));
  const short = new D(decimal(input.shortQty));
  const spotPrice = new D(positive(input.spotPrice.price));
  const perpPrice = new D(positive(input.perpetualPrice.price));
  const target = spot.times(positive(relationship.targetRatio));
  const mismatch = short.minus(target);
  const net = spot.minus(short);
  const max = D.max(target, short);
  const tolerance = new D(decimal(relationship.toleranceBase));
  const reasons: string[] = [];
  if (net.abs().gt(tolerance)) reasons.push(`${net.isPositive() ? 'Long' : 'Short'} directional exposure is ${net.abs().toFixed()} ${relationship.spot.asset}.`);
  if (mismatch.abs().gt(tolerance)) reasons.push(`Target hedge mismatch is ${mismatch.toFixed()} ${relationship.spot.asset}.`);

  const basisAbs = perpPrice.minus(spotPrice);
  const basis = {
    status: 'AVAILABLE' as const,
    absoluteQuote: basisAbs.toFixed(),
    pct: basisAbs.div(spotPrice).times(100).toFixed(6),
    reason: null,
  };

  let funding: V3RiskReport['funding'];
  if (!input.funding) funding = { ...unavailable('Funding data was not supplied.'), rate: null, intervalHours: null,
    estimatedPaymentQuote: null, kind: null };
  else if (options.now - input.funding.observedAt > options.maxAgeMs || input.funding.observedAt > options.now) {
    funding = { ...unavailable('Funding data is stale or future-dated.'), rate: null, intervalHours: null,
      estimatedPaymentQuote: null, kind: null };
  } else {
    const rate = new D(decimal(input.funding.rate, true));
    // Positive conventional perpetual funding is paid by longs to shorts; this report is from the short leg's perspective.
    funding = { status: 'AVAILABLE', rate: rate.toFixed(), intervalHours: input.funding.intervalHours,
      estimatedPaymentQuote: short.times(perpPrice).times(rate).toFixed(), kind: input.funding.kind, reason: null };
  }

  let liquidation: V3RiskReport['liquidation'];
  if (!input.liquidation?.liquidationPrice) {
    liquidation = { ...unavailable('The venue did not provide a liquidation price.'), distancePct: null,
      marginMode: input.liquidation?.marginMode ?? null };
  } else if (options.now - input.liquidation.observedAt > options.maxAgeMs || input.liquidation.observedAt > options.now) {
    liquidation = { ...unavailable('Liquidation data is stale or future-dated.'), distancePct: null,
      marginMode: input.liquidation.marginMode };
  } else {
    const mark = new D(positive(input.liquidation.markPrice));
    const liq = new D(positive(input.liquidation.liquidationPrice));
    liquidation = { status: 'AVAILABLE', distancePct: liq.minus(mark).div(mark).times(100).toFixed(4),
      marginMode: input.liquidation.marginMode, reason: input.liquidation.marginMode === 'ISOLATED' ? null :
        'Venue-provided cross/portfolio liquidation value; not recomputed as isolated margin.' };
  }

  const stresses = options.shockPcts.map(value => {
    const shock = new D(decimal(value, true));
    if (shock.abs().gt(100)) throw new PlumbError('INVALID_STRESS', 'Directional shock exceeds 100%.');
    return { shockPct: shock.toFixed(), directionalPnlQuote: net.times(spotPrice).times(shock).div(100).toFixed() };
  });
  return {
    relationshipId: relationship.id, asset: relationship.spot.asset, observedAt,
    directional: { netBase: net.toFixed(), netQuote: net.times(spotPrice).toFixed(),
      targetShortBase: target.toFixed(), mismatchBase: mismatch.toFixed(),
      matchPct: max.isZero() ? null : D.min(target, short).div(max).times(100).toFixed(2) },
    basis, funding, liquidation, stresses, reasons,
  };
}

export function rankV3Risks(reports: readonly V3RiskReport[]): V3RiskReport[] {
  const severity = (report: V3RiskReport): [number, InstanceType<typeof D>, InstanceType<typeof D>, string] => {
    const liquidation = report.liquidation.status === 'AVAILABLE' && report.liquidation.distancePct !== null
      ? new D(report.liquidation.distancePct).abs() : new D(Infinity);
    const urgent = liquidation.lte(10) ? 0 : report.reasons.length ? 1 : report.funding.status === 'UNAVAILABLE' ? 2 : 3;
    return [urgent, new D(report.directional.netQuote).abs().negated(), liquidation, report.relationshipId];
  };
  return [...reports].sort((a, b) => {
    const aa = severity(a); const bb = severity(b);
    if (aa[0] !== bb[0]) return aa[0] - bb[0];
    const notional = aa[1].comparedTo(bb[1]);
    if (notional) return notional;
    const liquidation = aa[2].comparedTo(bb[2]);
    if (liquidation) return liquidation;
    return aa[3].localeCompare(bb[3]);
  });
}
