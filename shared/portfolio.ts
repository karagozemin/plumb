import { D, decimal, positive } from './hedge.ts';
import { SKEW_MS, STALE_MS, PlumbError } from './types.ts';
import type { Connection, FinancialState } from './types.ts';
import type { Instrument } from './types.ts';
import { definition } from './registry.ts';
import type { HedgeAssignment, HedgeEnvironment } from './registry.ts';

export interface HedgeObservation {
  assignmentId: string;
  environment: HedgeEnvironment;
  spotQty: string;
  shortQty: string;
  refPrice: string;
  spotObservedAt: number;
  shortObservedAt: number;
  priceObservedAt: number;
  instrumentObservedAt: number;
  connection: Connection;
  supported: boolean;
}

export interface DirectionalStress {
  shockPct: string;
  estimatedDirectionalPnlUsdt: string;
}

export interface AssignedHedgeRisk {
  assignmentId: string;
  pairId: HedgeAssignment['pairId'];
  asset: string;
  environment: HedgeEnvironment;
  connection: Connection;
  state: FinancialState;
  netQuantity: string | null;
  netUsdt: string | null;
  targetShortQty: string | null;
  targetMismatchQty: string | null;
  matchedPct: string | null;
  mismatchPct: string | null;
  drifted: boolean;
  observedAt: number | null;
  ageMs: number | null;
  stress: DirectionalStress[];
  reason: string | null;
  spotQty: string | null;
  shortQty: string | null;
  refPrice: string | null;
}

export interface PortfolioOverview {
  generatedAt: number;
  items: AssignedHedgeRisk[];
  drifted: number;
  unavailable: number;
  totalAbsoluteNetUsdt: string;
}

export interface PortfolioPayload extends PortfolioOverview {
  instruments: Record<string, Instrument>;
}

export interface AuthenticatedHedgeRead {
  observation: HedgeObservation;
  instrument: Instrument;
  contract?: { basePerContract: string; baseQuantityStep: string };
}

function unknown(assignment: HedgeAssignment, connection: Connection, reason: string): AssignedHedgeRisk {
  const pair = definition(assignment.pairId);
  return {
    assignmentId: assignment.id, pairId: assignment.pairId, asset: pair.asset,
    environment: assignment.environment, connection, state: connection === 'FRESH' ? 'UNSUPPORTED' : 'UNKNOWN',
    netQuantity: null, netUsdt: null, targetShortQty: null, targetMismatchQty: null,
    matchedPct: null, mismatchPct: null, drifted: false, observedAt: null, ageMs: null, stress: [], reason,
    spotQty: null, shortQty: null, refPrice: null,
  };
}

function observationAge(observation: HedgeObservation, now: number): { fresh: boolean; observedAt: number; ageMs: number } {
  const times = [observation.spotObservedAt, observation.shortObservedAt,
    observation.priceObservedAt, observation.instrumentObservedAt];
  const oldest = Math.min(...times);
  const newest = Math.max(...times);
  return {
    fresh: times.every(Number.isSafeInteger) && oldest > 0 && now >= newest &&
      now - oldest <= STALE_MS && newest - oldest <= SKEW_MS,
    observedAt: newest,
    ageMs: Math.max(0, now - newest),
  };
}

export function measureAssignedHedge(assignment: HedgeAssignment, observation: HedgeObservation | null,
  shockPcts: readonly string[], now: number): AssignedHedgeRisk {
  const pair = definition(assignment.pairId);
  if (!observation) return unknown(assignment, 'CONNECTING', 'No authenticated observation is available.');
  if (observation.assignmentId !== assignment.id || observation.environment !== assignment.environment) {
    throw new PlumbError('SOURCE_MISMATCH', 'The observation does not belong to this hedge assignment and environment.');
  }
  if (!observation.supported) return unknown(assignment, 'FRESH', 'The observed instrument or account structure is unsupported.');
  if (observation.connection !== 'FRESH') return unknown(assignment, observation.connection, 'The venue connection is not fresh.');
  const age = observationAge(observation, now);
  if (!age.fresh) return unknown(assignment, 'STALE', 'The pair observation is stale or incoherent.');

  const spot = new D(decimal(observation.spotQty));
  const short = new D(decimal(observation.shortQty));
  const price = new D(positive(observation.refPrice));
  const target = spot.times(positive(assignment.targetRatio));
  const targetMismatch = short.minus(target);
  const max = D.max(target, short);
  const matched = max.isZero() ? null : D.min(target, short).times(100).div(max);
  const net = spot.minus(short);
  const threshold = new D(decimal(assignment.driftThresholdQty));
  const tolerance = D.max(new D(decimal(assignment.toleranceQty)), threshold);
  const state: FinancialState = !matched ? 'FLAT' : targetMismatch.abs().lte(tolerance) ? 'BALANCED'
    : targetMismatch.isPositive() ? 'SHORT_EXCESS' : 'SPOT_EXCESS';
  const stress = shockPcts.map(raw => {
    const shockPct = decimal(raw, true);
    if (new D(shockPct).abs().gt(100)) throw new PlumbError('INVALID_STRESS', 'Stress shocks must be between -100% and 100%.');
    return { shockPct, estimatedDirectionalPnlUsdt: net.times(price).times(shockPct).div(100).toFixed() };
  });
  return {
    assignmentId: assignment.id, pairId: assignment.pairId, asset: pair.asset,
    environment: assignment.environment, connection: 'FRESH', state,
    netQuantity: net.toFixed(), netUsdt: net.times(price).toFixed(),
    targetShortQty: target.toFixed(), targetMismatchQty: targetMismatch.toFixed(),
    matchedPct: matched?.toFixed(6) ?? null,
    mismatchPct: matched ? new D(100).minus(matched).toFixed(6) : null,
    drifted: state === 'SHORT_EXCESS' || state === 'SPOT_EXCESS',
    observedAt: age.observedAt, ageMs: age.ageMs, stress, reason: null,
    spotQty: spot.toFixed(), shortQty: short.toFixed(), refPrice: price.toFixed(),
  };
}

function priority(item: AssignedHedgeRisk): number {
  if (item.state === 'UNSUPPORTED') return 5;
  if (item.connection !== 'FRESH' || item.state === 'UNKNOWN') return 4;
  if (item.drifted) return 3;
  if (item.state === 'BALANCED') return 2;
  return 1;
}

export function portfolioOverview(entries: readonly { assignment: HedgeAssignment; observation: HedgeObservation | null }[],
  shockPcts: readonly string[] = ['-5', '5'], now = Date.now()): PortfolioOverview {
  const seen = new Set<string>();
  const items = entries.map(({ assignment, observation }) => {
    if (seen.has(assignment.id)) throw new PlumbError('DUPLICATE_ASSIGNMENT', 'Portfolio entries must be unique.');
    seen.add(assignment.id);
    return measureAssignedHedge(assignment, observation, shockPcts, now);
  }).sort((a, b) => {
    const byPriority = priority(b) - priority(a);
    if (byPriority) return byPriority;
    const left = new D(a.netUsdt ?? 0).abs();
    const right = new D(b.netUsdt ?? 0).abs();
    return right.comparedTo(left) || a.assignmentId.localeCompare(b.assignmentId);
  });
  return {
    generatedAt: now, items,
    drifted: items.filter(item => item.drifted).length,
    unavailable: items.filter(item => item.connection !== 'FRESH' || ['UNKNOWN', 'UNSUPPORTED'].includes(item.state)).length,
    totalAbsoluteNetUsdt: items.reduce((total, item) => total.plus(new D(item.netUsdt ?? 0).abs()), new D(0)).toFixed(),
  };
}
