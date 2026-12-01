import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRepairCandidates } from '../shared/repair-optimizer.ts';
import type { RepairCandidate } from '../shared/repair-optimizer.ts';

function candidate(patch: Partial<RepairCandidate> = {}): RepairCandidate {
  return { id: 'okx-short', relationshipId: 'eth-cross', venue: 'okx-demo', accountId: 'okx-primary',
    action: 'REDUCE_SHORT', qty: '0.004', availableQty: '1', averagePrice: '1660', worstPrice: '1661',
    spreadBps: '1', slippageBps: '2', estimatedFeeQuote: '0.00332', expectedResidualBase: '0',
    temporaryExposureBase: '-0.004', permissions: { accountRead: true, execution: true, reduceOnly: true },
    constraints: { step: '0.001', minQty: '0.001', minNotional: '5', maxQty: '100' }, dataFresh: true,
    ...patch };
}

test('repair optimizer compares exact executable alternatives without selecting one', () => {
  const result = compareRepairCandidates([candidate()], 1000);
  assert.equal(result.selectionRequired, true);
  assert.equal(result.alternatives[0]!.executable, true);
  assert.equal(result.alternatives[0]!.estimatedNotionalQuote, '6.64');
  assert.match(result.alternatives[0]!.partialFillOutcome, /no automatic follow-up/);
});

test('repair optimizer blocks stale, permissionless, inventory-unsafe and misaligned candidates', () => {
  const result = compareRepairCandidates([candidate({ qty: '0.0045', availableQty: '0.002', dataFresh: false,
    permissions: { accountRead: true, execution: false, reduceOnly: false } })], 1000);
  assert.equal(result.alternatives[0]!.executable, false);
  assert.deepEqual(result.alternatives[0]!.blocks, ['DATA_STALE', 'EXECUTION_PERMISSION_UNAVAILABLE',
    'REDUCE_ONLY_UNAVAILABLE', 'INSUFFICIENT_OWNED_INVENTORY', 'INVALID_QUANTITY_STEP']);
});

test('repair optimizer refuses to compare unrelated hedge relationships', () => {
  assert.throws(() => compareRepairCandidates([candidate(), candidate({ id: 'other', relationshipId: 'btc-cross' })]),
    /one hedge relationship/);
});
