import { createHash } from 'node:crypto';
import { PlumbError } from '../shared/types.ts';
import type { KeyValueStore } from '../shared/adapter.ts';

export type AuditKind = 'RISK_OBSERVATION' | 'DRIFT_EVIDENCE' | 'REPAIR_PREVIEW' | 'AUTHORIZATION' |
  'ORDER_SUBMISSION' | 'EXCHANGE_RESPONSE' | 'FILL_RECONCILIATION' | 'FINAL_ACCOUNT_OBSERVATION';

export interface AuditEntry {
  sequence: number;
  occurredAt: number;
  kind: AuditKind;
  evidenceId: string;
  payload: unknown;
  previousHash: string;
  hash: string;
}

function canonical(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new PlumbError('INVALID_AUDIT_PAYLOAD', 'Audit payload contains a non-finite number.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  throw new PlumbError('INVALID_AUDIT_PAYLOAD', 'Audit payload is not canonicalizable.');
}

function digest(entry: Omit<AuditEntry, 'hash'>): string {
  return createHash('sha256').update(canonical(entry)).digest('hex');
}

function safeEvidenceId(value: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/.test(value)) {
    throw new PlumbError('INVALID_AUDIT_ENTRY', 'Audit evidence identity is invalid.');
  }
  return value;
}

export function verifyAuditChain(entries: readonly AuditEntry[]): { valid: true; head: string; count: number } {
  let previousHash = '0'.repeat(64);
  for (const [index, entry] of entries.entries()) {
    if (entry.sequence !== index + 1 || entry.previousHash !== previousHash || digest({
      sequence: entry.sequence, occurredAt: entry.occurredAt, kind: entry.kind, evidenceId: entry.evidenceId,
      payload: entry.payload, previousHash: entry.previousHash,
    }) !== entry.hash) throw new PlumbError('AUDIT_CHAIN_INVALID', `Audit chain verification failed at sequence ${index + 1}.`);
    previousHash = entry.hash;
  }
  return { valid: true, head: previousHash, count: entries.length };
}

export class AuditChain {
  private readonly store: KeyValueStore;
  private readonly key: string;

  constructor(store: KeyValueStore, key = 'v3-audit-chain') {
    this.store = store;
    this.key = key;
  }

  list(): AuditEntry[] {
    const entries = this.store.get<AuditEntry[]>(this.key) ?? [];
    verifyAuditChain(entries);
    return structuredClone(entries);
  }

  append(kind: AuditKind, evidenceId: string, payload: unknown, occurredAt = Date.now()): AuditEntry {
    if (!Number.isSafeInteger(occurredAt) || occurredAt <= 0) throw new PlumbError('INVALID_AUDIT_ENTRY', 'Audit time is invalid.');
    const entries = this.list();
    const base = { sequence: entries.length + 1, occurredAt, kind, evidenceId: safeEvidenceId(evidenceId), payload,
      previousHash: entries.at(-1)?.hash ?? '0'.repeat(64) };
    const entry = { ...base, hash: digest(base) };
    entries.push(entry);
    this.store.set(this.key, entries);
    return structuredClone(entry);
  }

  appendOnce(kind: AuditKind, evidenceId: string, payload: unknown, occurredAt = Date.now()): AuditEntry {
    const existing = this.list().find(entry => entry.kind === kind && entry.evidenceId === evidenceId);
    return existing ?? this.append(kind, evidenceId, payload, occurredAt);
  }
}
