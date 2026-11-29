import assert from 'node:assert/strict';
import test from 'node:test';
import { RiskEventJournal, deriveRiskEvent } from '../shared/events.ts';
import type { AccountExecutionEvidence } from '../shared/events.ts';
import type { HedgeObservation } from '../shared/portfolio.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import type { KeyValueStore } from '../shared/adapter.ts';

class MemoryStore implements KeyValueStore {
  private readonly values = new Map<string, unknown>();
  get<T>(key: string): T | null { return (this.values.get(key) as T | undefined) ?? null; }
  set<T>(key: string, value: T): void { this.values.set(key, structuredClone(value)); }
}

const now = 2_000_000;
const assignment: HedgeAssignment = {
  id: 'btc-primary', pairId: 'btc-spot-btcusdt-short', environment: 'AUTHENTICATED_DEMO',
  venue: 'bybit-demo', accountId: 'account-a', targetRatio: '1', toleranceQty: '0.000001',
  driftThresholdQty: '0.0001', reservedSpotQty: '0.006',
};

function observation(spotQty: string, shortQty: string, overrides: Partial<HedgeObservation> = {}): HedgeObservation {
  return {
    assignmentId: assignment.id, environment: assignment.environment, spotQty, shortQty,
    refPrice: '60000', spotObservedAt: now, shortObservedAt: now, priceObservedAt: now,
    instrumentObservedAt: now, connection: 'FRESH', supported: true, ...overrides,
  };
}

function evidence(overrides: Partial<AccountExecutionEvidence> = {}): AccountExecutionEvidence {
  return {
    id: 'exec-1', environment: assignment.environment, venue: assignment.venue, accountId: assignment.accountId,
    market: 'SPOT', symbol: 'BTCUSDT', side: 'Sell', status: 'FILLED', filledQty: '0.004',
    executedAt: now, orderId: 'order-1', ...overrides,
  };
}

test('v2 drift events only claim a verified spot cause with matching authenticated evidence', () => {
  const verified = deriveRiskEvent({
    id: 'event-spot', assignment, before: observation('0.010', '0.010'), after: observation('0.006', '0.010'),
    evidence: [evidence()], now,
  });
  assert.equal(verified?.type, 'SPOT_CHANGE');
  assert.equal(verified?.cause, 'VERIFIED_SPOT_EXECUTION');
  assert.deepEqual(verified?.evidenceIds, ['exec-1']);
  assert.equal(verified?.afterRisk.state, 'SHORT_EXCESS');

  const wrongAccount = deriveRiskEvent({
    id: 'event-unknown', assignment, before: observation('0.010', '0.010'), after: observation('0.006', '0.010'),
    evidence: [evidence({ accountId: 'other-account' })], now,
  });
  assert.equal(wrongAccount?.cause, 'UNKNOWN_CAUSE');
  assert.deepEqual(wrongAccount?.evidenceIds, []);
});

test('v2 drift correlation combines multiple authenticated fills without over-claiming', () => {
  const combined = deriveRiskEvent({
    id: 'event-multi-fill', assignment, before: observation('0.010', '0.010'), after: observation('0.006', '0.010'),
    evidence: [evidence({ id: 'fill-a', filledQty: '0.0015' }), evidence({ id: 'fill-b', filledQty: '0.0025' })], now,
  });
  assert.equal(combined?.cause, 'VERIFIED_SPOT_EXECUTION');
  assert.deepEqual(combined?.evidenceIds, ['fill-a', 'fill-b']);
  const incomplete = deriveRiskEvent({
    id: 'event-incomplete-fill', assignment, before: observation('0.010', '0.010'), after: observation('0.006', '0.010'),
    evidence: [evidence({ id: 'fill-a', filledQty: '0.0015' })], now,
  });
  assert.equal(incomplete?.cause, 'UNKNOWN_CAUSE');
  assert.deepEqual(incomplete?.evidenceIds, []);
});

test('v2 drift events classify derivative repair, partial execution and unchanged observations', () => {
  const repaired = deriveRiskEvent({
    id: 'event-repair', assignment, before: observation('0.006', '0.010'), after: observation('0.006', '0.006'),
    evidence: [evidence({ id: 'exec-repair', market: 'LINEAR_PERPETUAL', side: 'Buy' })], now,
  });
  assert.equal(repaired?.type, 'SHORT_CHANGE');
  assert.equal(repaired?.cause, 'VERIFIED_DERIVATIVE_EXECUTION');
  assert.equal(repaired?.afterRisk.state, 'BALANCED');

  const partial = deriveRiskEvent({
    id: 'event-partial', assignment, before: observation('0.006', '0.010'), after: observation('0.006', '0.008'),
    evidence: [evidence({ id: 'exec-partial', market: 'LINEAR_PERPETUAL', side: 'Buy', status: 'PARTIAL', filledQty: '0.002' })], now,
  });
  assert.equal(partial?.type, 'PARTIAL_EXECUTION');
  assert.equal(partial?.cause, 'PARTIAL_EXECUTION');
  assert.equal(deriveRiskEvent({ id: 'none', assignment, before: observation('0.006', '0.006'),
    after: observation('0.006', '0.006'), now }), null);
});

test('v2 drift events fail closed for stale data and capture an authenticated baseline', () => {
  const baseline = deriveRiskEvent({ id: 'baseline', assignment, before: null, after: observation('0.006', '0.006'), now });
  assert.equal(baseline?.type, 'BASELINE');
  assert.equal(baseline?.cause, 'BASELINE');

  const stale = deriveRiskEvent({
    id: 'stale', assignment, before: observation('0.006', '0.006'),
    after: observation('0.006', '0.006', { spotObservedAt: now - 11_000 }), now,
  });
  assert.equal(stale?.type, 'STALE');
  assert.equal(stale?.cause, 'DATA_QUALITY');
  assert.equal(stale?.afterRisk.netUsdt, null);
});

test('v2 risk journal is durable, duplicate-safe and exports JSON and CSV evidence', () => {
  const store = new MemoryStore();
  const journal = new RiskEventJournal(store);
  const event = deriveRiskEvent({ id: 'event-export', assignment, before: null, after: observation('0.006', '0.006'), now });
  assert.ok(event);
  journal.append(event);
  assert.equal(new RiskEventJournal(store).list().length, 1);
  assert.throws(() => journal.append(event), { code: 'DUPLICATE_EVENT' });
  assert.match(journal.exportJson(), /"cause": "BASELINE"/);
  assert.match(journal.exportCsv(), /^id,assignmentId,/);
  assert.match(journal.exportCsv(), /event-export,btc-primary/);
});
