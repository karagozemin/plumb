import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateV3Risk, rankV3Risks } from '../shared/v3-risk.ts';
import type { V3RiskInput } from '../shared/v3-risk.ts';
import type { V3HedgeRelationship } from '../shared/v3-registry.ts';

const now = 1_800_000_000_000;
const relationship: V3HedgeRelationship = {
  id: 'eth-cross', targetRatio: '1', toleranceBase: '0.001', maxTimestampSkewMs: 2_000,
  spot: { kind: 'SPOT', venue: 'bybit-demo', accountId: 'spot-account', environment: 'AUTHENTICATED_DEMO',
    instrumentId: 'ETHUSDT', asset: 'ETH', quote: 'USDT', walletId: 'unified', allocationId: 'owned' },
  short: { kind: 'LINEAR_PERPETUAL_SHORT', venue: 'okx-demo', accountId: 'short-account',
    environment: 'AUTHENTICATED_DEMO', instrumentId: 'ETH-USDT-SWAP', asset: 'ETH', quote: 'USDT',
    positionId: 'net', positionMode: 'ONE_WAY', basePerContract: '0.1', baseQuantityStep: '0.001' },
};

function input(patch: Partial<V3RiskInput> = {}): V3RiskInput {
  return {
    relationship, spotQty: '0.996', shortQty: '1', spotObservedAt: now - 500, shortObservedAt: now - 400,
    spotPrice: { price: '1600', observedAt: now - 300, source: 'BYBIT_INDEX' },
    perpetualPrice: { price: '1601', observedAt: now - 200, source: 'OKX_MARK' },
    funding: { rate: '0.0001', intervalHours: 8, nextFundingAt: now + 3_600_000,
      observedAt: now - 200, source: 'OKX_CURRENT', kind: 'CURRENT' },
    liquidation: null,
    ...patch,
  };
}

test('V3 risk keeps direction, target mismatch, basis, funding and stress distinct', () => {
  const report = evaluateV3Risk(input(), { now, maxAgeMs: 5_000, shockPcts: ['5', '-5'] });
  assert.deepEqual(report.directional, { netBase: '-0.004', netQuote: '-6.4', targetShortBase: '0.996',
    mismatchBase: '0.004', matchPct: '99.60' });
  assert.equal(report.basis.absoluteQuote, '1');
  assert.equal(report.basis.pct, '0.062500');
  assert.equal(report.funding.estimatedPaymentQuote, '0.1601');
  assert.equal(report.liquidation.status, 'UNAVAILABLE');
  assert.deepEqual(report.stresses, [
    { shockPct: '5', directionalPnlQuote: '-0.32' },
    { shockPct: '-5', directionalPnlQuote: '0.32' },
  ]);
});

test('V3 uses venue liquidation data without pretending cross margin is isolated', () => {
  const report = evaluateV3Risk(input({ liquidation: { liquidationPrice: '1900', markPrice: '1600', observedAt: now - 100,
    source: 'VENUE', marginMode: 'CROSS' } }), { now, maxAgeMs: 5_000, shockPcts: [] });
  assert.equal(report.liquidation.distancePct, '18.7500');
  assert.match(report.liquidation.reason ?? '', /not recomputed/);
});

test('V3 rejects incoherent prices and leaves stale optional funding unavailable', () => {
  assert.throws(() => evaluateV3Risk(input({ perpetualPrice: { price: '1601', observedAt: now - 2_501, source: 'OKX' } }),
    { now, maxAgeMs: 5_000, shockPcts: [] }), /not synchronized/);
  const report = evaluateV3Risk(input({ funding: { ...input().funding!, observedAt: now - 8_000 } }),
    { now, maxAgeMs: 5_000, shockPcts: [] });
  assert.equal(report.funding.status, 'UNAVAILABLE');
});

test('V3 risk ranking is lexicographic and explainable', () => {
  const drift = evaluateV3Risk(input(), { now, maxAgeMs: 5_000, shockPcts: [] });
  const urgent = evaluateV3Risk(input({ relationship: { ...relationship, id: 'near-liquidation' },
    spotQty: '1', shortQty: '1', liquidation: { liquidationPrice: '1680', markPrice: '1600', observedAt: now - 100,
      source: 'VENUE', marginMode: 'ISOLATED' } }), { now, maxAgeMs: 5_000, shockPcts: [] });
  assert.deepEqual(rankV3Risks([drift, urgent]).map(item => item.relationshipId), ['near-liquidation', 'eth-cross']);
});
