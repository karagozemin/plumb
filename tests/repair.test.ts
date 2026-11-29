import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RepairService } from '../shared/repair.ts';
import { PAIR, PlumbError, TICKET_MS } from '../shared/types.ts';
import type { Execution, OrderEvidence } from '../shared/types.ts';
import { Storage } from '../server/ledger.ts';
import { FixtureVenue, memory, options, snapshot } from './fixtures.ts';

async function setup() {
  const venue = new FixtureVenue();
  const store = memory();
  const service = new RepairService(venue, store, { ...options, now: () => venue.at });
  await service.register();
  return { venue, service, store };
}

async function settle(service: RepairService, id: string, predicate: (record: Execution) => boolean): Promise<Execution> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await setImmediate();
    const record = service.execution(id);
    if (record && predicate(record)) return record;
  }
  assert.fail('Execution did not reach the expected state. Last: ' + JSON.stringify(service.execution(id)));
}

function evidence(venue: FixtureVenue, qty: string, state: 'FILLED' | 'CANCELLED' | 'OPEN' = 'FILLED'): OrderEvidence {
  return {
    orderId: 'demo-order', state, exchangeStatus: state, cumulativeQty: qty,
    terminalAt: state === 'OPEN' ? null : venue.at,
    fills: qty === '0' ? [] : [{ id: 'demo-fill', qty, price: '100000', at: venue.at, fee: '1', feeCurrency: 'USDT' }],
  };
}

test('T07 stale or incoherent reads clear the ticket and prevent orders', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onRead = async () => snapshot({ spotObservedAt: venue.at - 10_001 }, venue.at);
  await assert.rejects(service.confirm(ticket.id), { code: 'STALE_DATA' });
  assert.equal(service.peek().connection, 'STALE');
  assert.equal(service.peek().risk.state, 'UNKNOWN');
  assert.equal(venue.submitted.length, 0);
});

test('T08 expired previews and changed quantities require new approval', async () => {
  const { venue, service } = await setup();
  const first = await service.preview(PAIR);
  venue.at += TICKET_MS;
  await assert.rejects(service.confirm(first.id), { code: 'EXPIRED_TICKET' });
  const next = await service.preview(PAIR);
  venue.patch = { spotQty: '0.061' };
  await assert.rejects(service.confirm(next.id), { code: 'CHANGED_SNAPSHOT' });
  assert.equal(venue.submitted.length, 0);
});

test('T08 market drift and filter changes invalidate approval', async () => {
  const { venue, service } = await setup();
  let ticket = await service.preview(PAIR);
  venue.patch = { askPrice: '101000' };
  await assert.rejects(service.confirm(ticket.id), { code: 'CHANGED_SNAPSHOT' });
  venue.patch = {};
  ticket = await service.preview(PAIR);
  venue.patch = { instrument: { ...snapshot().instrument, minQty: '0.002' } };
  await assert.rejects(service.confirm(ticket.id), { code: 'CHANGED_SNAPSHOT' });
  assert.equal(venue.submitted.length, 0);
});

test('T09 conflicting open orders block at preview or after approval', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.patch = { openOrders: ['linear:other'] };
  await assert.rejects(service.confirm(ticket.id), { code: 'CONFLICTING_ORDER' });
  await assert.rejects(service.preview(PAIR), { code: 'CONFLICTING_ORDER' });
  assert.equal(venue.submitted.length, 0);
});

test('T10 concurrent duplicate approval returns the same persisted intent and sends once', async () => {
  const { venue, service, store } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => {
    assert.equal(store.get<{ latest: string }>('journal')?.latest, ticket.id);
    return 'demo-order';
  };
  const [first, second] = await Promise.all([service.confirm(ticket.id), service.confirm(ticket.id)]);
  assert.equal(first.id, second.id);
  assert.equal(first.linkId, second.linkId);
  assert.equal(venue.submitted.length, 1);
  assert.equal(venue.submitted[0]?.qty, '0.040');
  await settle(service, ticket.id, record => record.state === 'VERIFYING');
});

test('T10 failed durable intent write prevents a submission', async () => {
  const venue = new FixtureVenue();
  const store = memory();
  const original = store.set;
  store.set = (key, value) => {
    if (key === 'journal') throw new Error('disk full');
    original(key, value);
  };
  const service = new RepairService(venue, store, { ...options, now: () => venue.at });
  await service.register();
  const ticket = await service.preview(PAIR);
  await assert.rejects(service.confirm(ticket.id), /disk full/);
  assert.equal(venue.submitted.length, 0);
});

test('A single Demo authorization requires exact hedge quantities and survives restart', async () => {
  const venue = new FixtureVenue();
  const store = memory();
  const demoGrant = { id: 'limited-demo', spot: '0.006', short: '0.010' };
  const config = { ...options, now: () => venue.at, demoGrant };
  const service = new RepairService(venue, store, config);
  venue.patch = { spotQty: '0.007', shortQty: '0.01' };
  await service.register();
  await assert.rejects(service.preview(PAIR), { code: 'DEMO_GRANT_MISMATCH' });
  venue.patch = { spotQty: '0.006', shortQty: '0.01' };
  const ticket = await service.preview(PAIR);
  assert.equal(ticket.qty, '0.004');
  venue.onEvidence = async () => evidence(venue, '0.004');
  venue.onSubmit = async () => {
    venue.patch = { spotQty: '0.006', shortQty: '0.006' };
    return 'demo-order';
  };
  await service.confirm(ticket.id);
  await settle(service, ticket.id, record => record.state === 'VERIFIED');
  const restarted = new RepairService(venue, store, config);
  assert.equal(restarted.peek().canWrite, false);
  venue.patch = { spotQty: '0.006', shortQty: '0.01' };
  await assert.rejects(restarted.preview(PAIR), { code: 'WRITES_DISABLED' });
  assert.equal((await restarted.confirm(ticket.id)).state, 'VERIFIED');
  assert.equal(venue.submitted.length, 1);
});

test('T11 an acknowledgement and even a balanced account cannot prove a fill', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => {
    venue.patch = { shortQty: '0.06' };
    return 'demo-order';
  };
  venue.onEvidence = async () => evidence(venue, '0', 'OPEN');
  const outcome = await service.confirm(ticket.id);
  assert.equal(outcome.state, 'SUBMITTING');
  const verifying = await settle(service, ticket.id, record => record.state === 'VERIFYING');
  assert.equal(verifying.after, null);
  assert.equal(verifying.filledQty, '0');
});

test('T12 a terminal partial fill records the real remaining exposure, without resubmission', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => {
    venue.patch = { shortQty: '0.075' };
    return 'demo-order';
  };
  venue.onEvidence = async () => evidence(venue, '0.025', 'CANCELLED');
  await service.confirm(ticket.id);
  const receipt = await settle(service, ticket.id, record => record.state === 'RESIDUAL_EXPOSURE');
  assert.equal(receipt.filledQty, '0.025');
  assert.equal(receipt.afterRisk?.netBtc, '-0.015');
  assert.equal(receipt.afterRisk?.netUsdt, '-1500');
  assert.equal(venue.submitted.length, 1);
});

test('T13 submission timeout locks writes and never resends during reconciliation', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => { throw new PlumbError('OFFLINE', 'Timeout'); };
  await service.confirm(ticket.id);
  await settle(service, ticket.id, record => record.state === 'UNKNOWN_OUTCOME' && venue.checks === 1);
  await assert.rejects(service.preview(PAIR), { code: 'UNKNOWN_OUTCOME' });
  venue.at += 20_000;
  await service.status();
  await settle(service, ticket.id, record => record.updatedAt === venue.at);
  assert.equal(venue.checks, 2);
  assert.equal(venue.submitted.length, 1);
});

test('T14 SQLite restart reopens the unresolved intent and reconciles without a second submit', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'plumb-restart-'));
  const path = join(directory, 'demo.sqlite');
  let database = new Storage(path);
  try {
    const beforeVenue = new FixtureVenue();
    const original = new RepairService(beforeVenue, database.scope('demo'), { ...options, now: () => beforeVenue.at });
    await original.register();
    const ticket = await original.preview(PAIR);
    beforeVenue.onSubmit = async () => { throw new PlumbError('OFFLINE', 'Unknown after sending'); };
    await original.confirm(ticket.id);
    await settle(original, ticket.id, record => record.state === 'UNKNOWN_OUTCOME' && beforeVenue.checks === 1);
    assert.throws(() => new Storage(path));
    database.close();

    database = new Storage(path);
    const afterVenue = new FixtureVenue();
    afterVenue.patch = { shortQty: '0.06' };
    afterVenue.onEvidence = async () => evidence(afterVenue, '0.04');
    const restored = new RepairService(afterVenue, database.scope('demo'), { ...options, now: () => afterVenue.at });
    assert.equal(restored.peek().execution?.state, 'UNKNOWN_OUTCOME');
    await restored.status();
    const receipt = await settle(restored, ticket.id, record => record.state === 'VERIFIED');
    assert.equal(receipt.afterRisk?.state, 'BALANCED');
    assert.equal(afterVenue.submitted.length, 0);
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('T15 duplicate execution IDs count once; fill plus fresh corroborating quantities restores balance', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => {
    venue.patch = { shortQty: '0.06' };
    return 'demo-order';
  };
  venue.onEvidence = async () => {
    const result = evidence(venue, '0.04');
    return { ...result, fills: [...result.fills, ...result.fills] };
  };
  await service.confirm(ticket.id);
  const receipt = await settle(service, ticket.id, record => record.state === 'VERIFIED');
  assert.equal(receipt.fills.length, 1);
  assert.equal(receipt.filledQty, '0.04');
  assert.equal(receipt.after?.shortQty, '0.06');
  assert.equal(receipt.afterRisk?.netUsdt, '0');
});

test('T15 an independently balanced but differently sized account does not corroborate the repair', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onSubmit = async () => {
    venue.patch = { spotQty: '0.05', shortQty: '0.05' };
    return 'demo-order';
  };
  venue.onEvidence = async () => evidence(venue, '0.04');
  await service.confirm(ticket.id);
  const receipt = await settle(service, ticket.id, record => record.state === 'VERIFYING' && record.filledQty === '0.04');
  assert.equal(receipt.afterRisk?.netUsdt, '0');
  assert.match(receipt.note, /corroborate/);
  await assert.rejects(service.preview(PAIR), { code: 'UNKNOWN_OUTCOME' });
});

test('Known terminal no-fill results clear the lock and refresh account state', async () => {
  const { venue, service } = await setup();
  const ticket = await service.preview(PAIR);
  venue.onEvidence = async () => evidence(venue, '0', 'CANCELLED');
  await service.confirm(ticket.id);
  const receipt = await settle(service, ticket.id, record => record.state === 'CANCELLED');
  assert.equal(receipt.afterRisk?.state, 'SHORT_EXCESS');
  assert.notEqual((await service.preview(PAIR)).id, ticket.id);
});
