import assert from 'node:assert/strict';
import test from 'node:test';
import { configuredSentinel, SentinelNotifier, sentinelRiskAlerts } from '../server/sentinel.ts';
import type { V3RiskReport } from '../shared/v3-risk.ts';
import { memory } from './fixtures.ts';

const alert = { id: 'drift:1', type: 'HEDGE_DRIFT' as const, relationshipId: 'btc-cross', title: 'BTC hedge drift',
  summary: 'Net short 12 USDT', observedAt: 1_000, exposureQuote: '-12', evidenceIds: ['risk:1'] };

test('Sentinel sends inspection-only alerts once with cooldown and deep link', async () => {
  const messages: string[] = [];
  const notifier = new SentinelNotifier(memory(), { send: async (_recipient, message) => { messages.push(message); return 'receipt:1'; } },
    '123456789', { cooldownMs: 10_000, minAbsoluteExposureQuote: '5', quietHours: null,
      companionUrl: 'https://plumb-g2.vercel.app/#paper-console' });
  assert.equal((await notifier.notify(alert, 2_000)).sent, true);
  assert.equal((await notifier.notify(alert, 2_100)).reason, 'DUPLICATE');
  assert.match(messages[0]!, /Open PLUMB/);
  assert.doesNotMatch(messages[0]!, /approve|execute|confirm/i);
});

test('Sentinel enforces thresholds, quiet hours and recipient validation', async () => {
  const transport = { send: async () => 'never' };
  const below = new SentinelNotifier(memory(), transport, '123456789', { cooldownMs: 0, minAbsoluteExposureQuote: '20',
    quietHours: null, companionUrl: 'https://plumb-g2.vercel.app/' });
  assert.equal((await below.notify(alert, 2_000)).reason, 'BELOW_THRESHOLD');
  const quiet = new SentinelNotifier(memory(), transport, '123456789', { cooldownMs: 0, minAbsoluteExposureQuote: '0',
    quietHours: { startMinute: 0, endMinute: 1_440, utcOffsetMinutes: 0 }, companionUrl: 'https://plumb-g2.vercel.app/' });
  assert.equal((await quiet.notify(alert, 2_000)).reason, 'QUIET_HOURS');
  assert.throws(() => new SentinelNotifier(memory(), transport, 'not-a-chat', { cooldownMs: 0,
    minAbsoluteExposureQuote: '0', quietHours: null, companionUrl: 'https://plumb-g2.vercel.app/' }), /recipient/);
});

test('Sentinel runtime configuration is opt-in, complete and secret-safe', () => {
  assert.equal(configuredSentinel({}, memory()), null);
  assert.throws(() => configuredSentinel({ PLUMB_SENTINEL_ENABLED: 'true' }, memory()), /requires a bot token/);
  const fixtureToken = ['123456', 'abcdefghijklmnopqrstuvwxyzABCDE'].join(':');
  assert.throws(() => configuredSentinel({ PLUMB_SENTINEL_ENABLED: 'true', TELEGRAM_BOT_TOKEN: fixtureToken,
    TELEGRAM_RECIPIENT_ID: '123456789', PLUMB_SENTINEL_COMPANION_URL: 'http://localhost' }, memory()), /HTTPS/);
});

test('Sentinel projects only threshold-crossing funding and venue liquidation observations', () => {
  const report: V3RiskReport = { relationshipId: 'eth-cross', asset: 'ETH', observedAt: 1_000,
    directional: { netBase: '0', netQuote: '0', targetShortBase: '1', mismatchBase: '0', matchPct: '100' },
    basis: { status: 'AVAILABLE', absoluteQuote: '1', pct: '0.05', reason: null },
    funding: { status: 'AVAILABLE', rate: '0.0002', intervalHours: 8, estimatedPaymentQuote: '0.4',
      kind: 'CURRENT', reason: null },
    liquidation: { status: 'AVAILABLE', distancePct: '8', marginMode: 'CROSS', reason: 'venue provided' },
    stresses: [], reasons: [] };
  const alerts = sentinelRiskAlerts(report, { minAbsoluteFundingBps: '1', maxLiquidationDistancePct: '10' });
  assert.deepEqual(alerts.map(value => value.type), ['FUNDING_RISK', 'LIQUIDATION_WARNING']);
  assert.equal(sentinelRiskAlerts({ ...report, funding: { ...report.funding, rate: '0.00001' },
    liquidation: { ...report.liquidation, distancePct: '11' } },
  { minAbsoluteFundingBps: '1', maxLiquidationDistancePct: '10' }).length, 0);
  const long = sentinelRiskAlerts({ ...report, relationshipId: 'r'.repeat(120) },
    { minAbsoluteFundingBps: '1', maxLiquidationDistancePct: '10' });
  assert.ok(long.every(alert => alert.id.length <= 120 && alert.evidenceIds.every(id => id.length <= 120)));
});
