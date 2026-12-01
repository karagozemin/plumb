import { D, decimal, positive } from './hedge.ts';
import { PlumbError } from './types.ts';

export type V3Environment = 'PAPER' | 'TESTNET' | 'AUTHENTICATED_DEMO';
export type V3Asset = 'BTC' | 'ETH' | 'SOL';
export type V3Quote = 'USDT' | 'USD';

export interface V3LegIdentity {
  venue: string;
  accountId: string;
  environment: V3Environment;
  instrumentId: string;
  asset: V3Asset;
  quote: V3Quote;
}

export interface V3SpotLeg extends V3LegIdentity {
  kind: 'SPOT';
  walletId: string;
  allocationId: string;
}

export interface V3ShortLeg extends V3LegIdentity {
  kind: 'LINEAR_PERPETUAL_SHORT';
  positionId: string;
  positionMode: 'ONE_WAY';
  basePerContract: string;
  baseQuantityStep: string;
}

export interface V3HedgeRelationship {
  id: string;
  spot: V3SpotLeg;
  short: V3ShortLeg;
  targetRatio: string;
  toleranceBase: string;
  maxTimestampSkewMs: number;
}

const SAFE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;

function safe(value: string, label: string): string {
  if (!SAFE.test(value)) throw new PlumbError('INVALID_RELATIONSHIP', `${label} is invalid.`);
  return value;
}

function validateLeg(leg: V3LegIdentity): void {
  safe(leg.venue, 'Venue');
  safe(leg.accountId, 'Account');
  safe(leg.instrumentId, 'Instrument');
  if (!['BTC', 'ETH', 'SOL'].includes(leg.asset) || !['USDT', 'USD'].includes(leg.quote)) {
    throw new PlumbError('UNSUPPORTED_RELATIONSHIP', 'The leg asset or quote currency is unsupported.');
  }
}

export function validateV3Relationship(input: V3HedgeRelationship): V3HedgeRelationship {
  const value = structuredClone(input);
  safe(value.id, 'Relationship ID');
  validateLeg(value.spot);
  validateLeg(value.short);
  safe(value.spot.walletId, 'Wallet');
  safe(value.spot.allocationId, 'Allocation');
  safe(value.short.positionId, 'Position');
  if (value.spot.asset !== value.short.asset || value.spot.quote !== value.short.quote) {
    throw new PlumbError('INCOMPATIBLE_LEGS', 'Both legs must share an asset and compatible quote currency.');
  }
  if (value.spot.environment !== value.short.environment) {
    throw new PlumbError('MIXED_ENVIRONMENT', 'A relationship cannot mix Paper, Testnet and Demo legs.');
  }
  const ratio = new D(positive(value.targetRatio));
  if (ratio.gt(10)) throw new PlumbError('INVALID_RELATIONSHIP', 'The target ratio is outside the supported range.');
  decimal(value.toleranceBase);
  positive(value.short.basePerContract);
  positive(value.short.baseQuantityStep);
  if (!Number.isSafeInteger(value.maxTimestampSkewMs) || value.maxTimestampSkewMs < 0 || value.maxTimestampSkewMs > 60_000) {
    throw new PlumbError('INVALID_RELATIONSHIP', 'Timestamp skew must be an integer from 0 to 60 seconds.');
  }
  return value;
}

export function v3SpotResourceKey(value: V3HedgeRelationship): string {
  const leg = value.spot;
  return `${leg.environment}:${leg.venue}:${leg.accountId}:wallet:${leg.walletId}:${leg.asset}:allocation:${leg.allocationId}`;
}

export function v3ShortResourceKey(value: V3HedgeRelationship): string {
  const leg = value.short;
  return `${leg.environment}:${leg.venue}:${leg.accountId}:position:${leg.positionId}:${leg.instrumentId}`;
}

export function contractsToBase(contracts: string, leg: V3ShortLeg): string {
  const result = new D(decimal(contracts)).times(positive(leg.basePerContract));
  const step = new D(positive(leg.baseQuantityStep));
  if (!result.div(step).isInteger()) {
    throw new PlumbError('INVALID_CONTRACT_UNITS', 'Contract quantity does not align to the base-asset step.');
  }
  return result.toFixed();
}

export function assertV3ObservationSkew(times: readonly number[], maxSkewMs: number, now: number, maxAgeMs: number): number {
  if (!times.length || !Number.isSafeInteger(now) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      times.some(time => !Number.isSafeInteger(time) || time <= 0 || time > now)) {
    throw new PlumbError('INVALID_OBSERVATION_TIME', 'Observation timestamps are invalid.');
  }
  const oldest = Math.min(...times);
  const newest = Math.max(...times);
  if (newest - oldest > maxSkewMs) throw new PlumbError('TIMESTAMP_SKEW', 'Cross-venue observations are not synchronized.');
  if (now - oldest > maxAgeMs) throw new PlumbError('STALE_OBSERVATION', 'A required cross-venue observation is stale.');
  return newest;
}

export class V3HedgeRegistry {
  private readonly values = new Map<string, V3HedgeRelationship>();

  constructor(initial: readonly V3HedgeRelationship[] = []) {
    for (const value of initial) this.register(value);
  }

  register(input: V3HedgeRelationship): V3HedgeRelationship {
    const value = validateV3Relationship(input);
    if (this.values.has(value.id)) throw new PlumbError('DUPLICATE_RELATIONSHIP', 'This relationship already exists.');
    const spot = v3SpotResourceKey(value);
    const short = v3ShortResourceKey(value);
    for (const existing of this.values.values()) {
      if (v3SpotResourceKey(existing) === spot) {
        throw new PlumbError('SHARED_SPOT_INVENTORY', 'This wallet allocation already belongs to another hedge.');
      }
      if (v3ShortResourceKey(existing) === short) {
        throw new PlumbError('SHARED_SHORT_POSITION', 'This derivative position already belongs to another hedge.');
      }
    }
    this.values.set(value.id, value);
    return structuredClone(value);
  }

  list(): V3HedgeRelationship[] {
    return [...this.values.values()].map(value => structuredClone(value));
  }
}
