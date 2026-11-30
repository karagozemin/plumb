import assert from 'node:assert/strict';
import { configuredSentinel } from '../server/sentinel.ts';

class MemoryStore {
  values = new Map();
  get(key) { return structuredClone(this.values.get(key)); }
  set(key, value) { this.values.set(key, structuredClone(value)); }
  delete(key) { this.values.delete(key); }
}

const notifier = configuredSentinel(process.env, new MemoryStore());
if (!notifier) {
  throw new Error('Sentinel is disabled. Complete docs/SENTINEL.md before running delivery verification.');
}

const now = Date.now();
const run = `verify-${now}`;
const alerts = [
  { id: `${run}:drift`, type: 'HEDGE_DRIFT', title: '[Verification] Hedge drift',
    summary: 'Synthetic notification-path check; no account drift or order is claimed.', exposureQuote: '-250' },
  { id: `${run}:funding`, type: 'FUNDING_RISK', title: '[Verification] Funding risk',
    summary: 'Synthetic funding notification-path check; no rate is claimed.' },
  { id: `${run}:stale`, type: 'ACCOUNT_STALE', title: '[Verification] Account data stale',
    summary: 'Synthetic stale-data notification-path check.' },
  { id: `${run}:receipt`, type: 'EXECUTION_RECEIPT', title: '[Verification] Execution receipt',
    summary: 'Synthetic receipt notification-path check; no exchange execution is claimed.' },
].map((value, index) => ({ ...value, relationshipId: 'sentinel-smoke', observedAt: now + index,
  evidenceIds: [`sentinel:${run}:${index}`] }));

const results = [];
for (const alert of alerts) results.push({ type: alert.type, ...(await notifier.notify(alert, now + 10)) });
const duplicate = await notifier.notify(alerts[0], now + 20);
assert.equal(duplicate.reason, 'DUPLICATE');
console.log(JSON.stringify({ configuredRecipient: 'HASHED_IN_RESULT', results, duplicate: duplicate.reason }, null, 2));
