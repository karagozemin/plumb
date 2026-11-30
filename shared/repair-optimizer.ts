import { D, decimal, positive } from './hedge.ts';
import { PlumbError } from './types.ts';

export type OptimizerAction = 'REDUCE_SHORT' | 'REDUCE_SPOT';

export interface RepairCandidate {
  id: string;
  relationshipId: string;
  venue: string;
  accountId: string;
  action: OptimizerAction;
  qty: string;
  availableQty: string;
  averagePrice: string;
  worstPrice: string;
  spreadBps: string;
  slippageBps: string;
  estimatedFeeQuote: string;
  expectedResidualBase: string;
  temporaryExposureBase: string;
  permissions: { accountRead: boolean; execution: boolean; reduceOnly: boolean };
  constraints: { step: string; minQty: string; minNotional: string; maxQty: string };
  dataFresh: boolean;
}

export interface RepairAlternative extends RepairCandidate {
  executable: boolean;
  blocks: string[];
  estimatedNotionalQuote: string;
  estimatedExplicitCostQuote: string;
  partialFillOutcome: string;
  failureOutcome: string;
}

export interface RepairComparison {
  relationshipId: string;
  generatedAt: number;
  selectionRequired: true;
  alternatives: RepairAlternative[];
}

const SAFE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;

export function compareRepairCandidates(candidates: readonly RepairCandidate[], generatedAt = Date.now()): RepairComparison {
  if (!candidates.length || !Number.isSafeInteger(generatedAt) || generatedAt <= 0) {
    throw new PlumbError('INVALID_REPAIR_COMPARISON', 'Repair candidates and generation time are required.');
  }
  const relationshipId = candidates[0]!.relationshipId;
  if (!SAFE.test(relationshipId) || candidates.some(candidate => candidate.relationshipId !== relationshipId)) {
    throw new PlumbError('CROSS_PAIR_COMPARISON', 'Only alternatives for one hedge relationship can be compared.');
  }
  const alternatives = candidates.map(candidate => {
    if (!SAFE.test(candidate.id) || !SAFE.test(candidate.venue) || !SAFE.test(candidate.accountId)) {
      throw new PlumbError('INVALID_REPAIR_COMPARISON', 'Repair candidate identity is invalid.');
    }
    const qty = new D(positive(candidate.qty));
    const available = new D(decimal(candidate.availableQty));
    const average = new D(positive(candidate.averagePrice));
    const step = new D(positive(candidate.constraints.step));
    const minQty = new D(positive(candidate.constraints.minQty));
    const maxQty = new D(positive(candidate.constraints.maxQty));
    const notional = qty.times(average);
    const blocks: string[] = [];
    if (!candidate.dataFresh) blocks.push('DATA_STALE');
    if (!candidate.permissions.accountRead) blocks.push('ACCOUNT_READ_UNAVAILABLE');
    if (!candidate.permissions.execution) blocks.push('EXECUTION_PERMISSION_UNAVAILABLE');
    if (candidate.action === 'REDUCE_SHORT' && !candidate.permissions.reduceOnly) blocks.push('REDUCE_ONLY_UNAVAILABLE');
    if (qty.gt(available)) blocks.push('INSUFFICIENT_OWNED_INVENTORY');
    if (!qty.div(step).isInteger()) blocks.push('INVALID_QUANTITY_STEP');
    if (qty.lt(minQty)) blocks.push('BELOW_MINIMUM_QUANTITY');
    if (qty.gt(maxQty)) blocks.push('ABOVE_MAXIMUM_QUANTITY');
    if (notional.lt(positive(candidate.constraints.minNotional))) blocks.push('BELOW_MINIMUM_NOTIONAL');
    const explicitCost = new D(decimal(candidate.estimatedFeeQuote)).plus(
      notional.times(new D(decimal(candidate.spreadBps, true)).plus(decimal(candidate.slippageBps, true))).div(10_000));
    return {
      ...structuredClone(candidate), executable: blocks.length === 0, blocks,
      estimatedNotionalQuote: notional.toFixed(), estimatedExplicitCostQuote: explicitCost.toFixed(),
      partialFillOutcome: `Residual exposure is recomputed from verified fills; no automatic follow-up order.`,
      failureOutcome: `No blind retry. Unknown outcomes lock ${candidate.accountId} until reconciliation.`,
    };
  });
  return { relationshipId, generatedAt, selectionRequired: true, alternatives };
}
