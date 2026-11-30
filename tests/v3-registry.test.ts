import assert from 'node:assert/strict';
import test from 'node:test';
import { assertV3ObservationSkew, contractsToBase, V3HedgeRegistry } from '../shared/v3-registry.ts';
import type { V3HedgeRelationship } from '../shared/v3-registry.ts';

function relationship(patch: Partial<V3HedgeRelationship> = {}): V3HedgeRelationship {
  return {
    id: 'eth-cross-venue', targetRatio: '1', toleranceBase: '0.001', maxTimestampSkewMs: 2_000,
    spot: { kind: 'SPOT', venue: 'bybit-demo', accountId: 'bybit-primary', environment: 'AUTHENTICATED_DEMO',
      instrumentId: 'ETHUSDT', asset: 'ETH', quote: 'USDT', walletId: 'unified', allocationId: 'eth-owned' },
    short: { kind: 'LINEAR_PERPETUAL_SHORT', venue: 'okx-demo', accountId: 'okx-primary',
      environment: 'AUTHENTICATED_DEMO', instrumentId: 'ETH-USDT-SWAP', asset: 'ETH', quote: 'USDT',
      positionId: 'net', positionMode: 'ONE_WAY', basePerContract: '0.1', baseQuantityStep: '0.001' },
    ...patch,
  };
}

test('V3 registry owns independent cross-venue inventory and position resources', () => {
  const registry = new V3HedgeRegistry([relationship()]);
  assert.equal(registry.list()[0]!.spot.venue, 'bybit-demo');
  assert.equal(registry.list()[0]!.short.venue, 'okx-demo');
  assert.throws(() => registry.register(relationship({ id: 'duplicate-allocation', short: {
    ...relationship().short, positionId: 'net-2' } })), /wallet allocation/);
  assert.throws(() => registry.register(relationship({ id: 'duplicate-position', spot: {
    ...relationship().spot, allocationId: 'eth-owned-2' } })), /derivative position/);
});

test('V3 contract conversion preserves base units and rejects an invalid base step', () => {
  assert.equal(contractsToBase('0.04', relationship().short), '0.004');
  assert.throws(() => contractsToBase('0.045', relationship().short), /base-asset step/);
});

test('V3 cross-venue timing rejects stale and skewed observations', () => {
  assert.equal(assertV3ObservationSkew([10_000, 11_500], 2_000, 12_000, 3_000), 11_500);
  assert.throws(() => assertV3ObservationSkew([10_000, 12_001], 2_000, 13_000, 5_000), /not synchronized/);
  assert.throws(() => assertV3ObservationSkew([5_000, 5_100], 2_000, 12_000, 3_000), /stale/);
});
