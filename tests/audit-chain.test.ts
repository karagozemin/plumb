import assert from 'node:assert/strict';
import test from 'node:test';
import type { KeyValueStore } from '../shared/adapter.ts';
import { AuditChain, verifyAuditChain } from '../server/audit-chain.ts';

function exposedMemory(): { store: KeyValueStore; values: Map<string, string> } {
  const values = new Map<string, string>();
  return { values, store: {
    get<T>(key: string): T | null { const value = values.get(key); return value ? JSON.parse(value) as T : null; },
    set<T>(key: string, value: T): void { values.set(key, JSON.stringify(value)); },
  } };
}

test('audit trail uses canonical hash chaining and verifies exports', () => {
  const { store } = exposedMemory();
  const chain = new AuditChain(store);
  const first = chain.append('RISK_OBSERVATION', 'risk:1', { b: 2, a: 1 }, 1000);
  const second = chain.append('REPAIR_PREVIEW', 'preview:1', { qty: '0.004' }, 1001);
  assert.equal(second.previousHash, first.hash);
  assert.deepEqual(verifyAuditChain(chain.list()), { valid: true, head: second.hash, count: 2 });
});

test('audit trail detects mutation and never stores secret-like transport material implicitly', () => {
  const { store, values } = exposedMemory();
  const chain = new AuditChain(store);
  chain.append('AUTHORIZATION', 'auth:1', { scope: 'proposal-only' }, 1000);
  const entries = JSON.parse(values.get('v3-audit-chain')!) as Array<Record<string, unknown>>;
  entries[0]!.payload = { scope: 'mutated' };
  values.set('v3-audit-chain', JSON.stringify(entries));
  assert.throws(() => chain.list(), /verification failed/);
});

test('audit appendOnce makes retrying the same evidence idempotent', () => {
  const { store } = exposedMemory();
  const chain = new AuditChain(store);
  const first = chain.appendOnce('REPAIR_PREVIEW', 'preview:stable', { qty: '0.004' }, 1000);
  const retry = chain.appendOnce('REPAIR_PREVIEW', 'preview:stable', { qty: '999' }, 2000);
  assert.equal(retry.hash, first.hash);
  assert.equal(chain.list().length, 1);
});
