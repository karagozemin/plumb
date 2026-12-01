import assert from 'node:assert/strict';
import test from 'node:test';
import { VENUE_CAPABILITIES } from '../shared/capabilities.ts';
import { judgeScenarios } from '../shared/v3-scenarios.ts';

test('Judge Mode exposes ten unique, explicitly evidenced Paper scenarios', () => {
  const scenarios = judgeScenarios();
  assert.equal(scenarios.length, 10);
  assert.equal(new Set(scenarios.map(value => value.id)).size, 10);
  assert.ok(scenarios.every(value => value.evidence.length && value.details.length));
  assert.equal(scenarios.find(value => value.id === 'ambiguous-response')?.stage, 'UNRESOLVED');
  assert.equal(scenarios.find(value => value.id === 'verified-recovery')?.stage, 'VERIFIED');
});

test('venue capability matrix never promotes unimplemented expansion venues', () => {
  assert.equal(VENUE_CAPABILITIES.find(value => value.venue === 'Bybit')?.fillReconciliation, 'VERIFIED_DEMO');
  assert.equal(VENUE_CAPABILITIES.find(value => value.venue === 'OKX')?.reduceOnly, 'VERIFIED_DEMO');
  assert.equal(VENUE_CAPABILITIES.find(value => value.venue === 'OKX')?.funding, 'VERIFIED_DEMO');
  assert.equal(VENUE_CAPABILITIES.find(value => value.venue === 'OKX')?.liquidation, 'VERIFIED_DEMO');
  for (const venue of ['Binance', 'Coinbase', 'Interactive Brokers']) {
    const record = VENUE_CAPABILITIES.find(value => value.venue === venue);
    assert.ok(record);
    assert.ok(Object.values(record!).filter(value => value === 'UNAVAILABLE').length >= 8);
  }
});
