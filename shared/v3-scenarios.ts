import { compareRepairCandidates } from './repair-optimizer.ts';
import { parseVoiceIntent } from './voice.ts';

export type JudgeScenarioId = 'hidden-exposure' | 'portfolio-ranking' | 'cross-exchange' | 'funding-deterioration' |
  'liquidation-warning' | 'voice-inspection' | 'repair-comparison' | 'partial-execution' | 'ambiguous-response' | 'verified-recovery';

export interface JudgeScenario {
  id: JudgeScenarioId;
  title: string;
  premise: string;
  stage: 'DETECTED' | 'WARNING' | 'PREPARED' | 'PARTIAL' | 'UNRESOLVED' | 'VERIFIED';
  primary: string;
  details: string[];
  evidence: string[];
}

export function judgeScenarios(): JudgeScenario[] {
  const comparison = compareRepairCandidates([{
    id: 'okx-reduce-short', relationshipId: 'eth-cross-demo', venue: 'OKX-Demo', accountId: 'okx-paper',
    action: 'REDUCE_SHORT', qty: '0.004', availableQty: '1', averagePrice: '1660.87', worstPrice: '1661',
    spreadBps: '1', slippageBps: '2', estimatedFeeQuote: '0.00332174', expectedResidualBase: '0',
    temporaryExposureBase: '-0.004', permissions: { accountRead: true, execution: true, reduceOnly: true },
    constraints: { step: '0.001', minQty: '0.001', minNotional: '5', maxQty: '100' }, dataFresh: true,
  }, {
    id: 'unavailable-spot-buy', relationshipId: 'eth-cross-demo', venue: 'Bybit-Demo', accountId: 'bybit-paper',
    action: 'REDUCE_SHORT', qty: '0.004', availableQty: '0', averagePrice: '1661.4', worstPrice: '1662',
    spreadBps: '2', slippageBps: '4', estimatedFeeQuote: '0.0034', expectedResidualBase: '0', temporaryExposureBase: '-0.004',
    permissions: { accountRead: true, execution: false, reduceOnly: false },
    constraints: { step: '0.001', minQty: '0.001', minNotional: '5', maxQty: '100' }, dataFresh: true,
  }], 1_800_000_000_000);
  return [
    { id: 'hidden-exposure', title: 'Hidden directional exposure', premise: 'An external spot sale changes only the owned wallet.',
      stage: 'DETECTED', primary: '−0.004 BTC · net short', details: ['Spot 0.006 BTC', 'Short 0.010 BTC', 'Quantity match 60%'], evidence: ['paper:spot-sale:004'] },
    { id: 'portfolio-ranking', title: 'Multi-asset Risk Radar', premise: 'Three hedge relationships have different severity and data quality.',
      stage: 'WARNING', primary: 'ETH liquidation risk ranks first', details: ['ETH 8% to venue liquidation', 'BTC directional drift second', 'SOL stale — calculations unavailable'], evidence: ['paper:portfolio:ranked'] },
    { id: 'cross-exchange', title: 'Cross-exchange hedge', premise: 'Bybit spot is explicitly paired with an OKX perpetual short.',
      stage: 'DETECTED', primary: 'Bybit +0.996 ETH ↔ OKX −1 ETH', details: ['Independent account identities', '900 ms timestamp skew accepted', '−0.004 ETH aggregate exposure'], evidence: ['paper:cross-venue:eth'] },
    { id: 'funding-deterioration', title: 'Funding deterioration', premise: 'Quantity remains aligned while the current funding observation changes.',
      stage: 'WARNING', primary: 'Matched 100% · funding cost rising', details: ['Current rate −0.012% / 8h', 'Estimated next payment labeled, not predicted', 'Directional PnL remains separate'], evidence: ['paper:funding:current'] },
    { id: 'liquidation-warning', title: 'Liquidation distance', premise: 'The venue supplies a cross-margin liquidation price.',
      stage: 'WARNING', primary: '8.0% to venue liquidation', details: ['Cross margin — venue-provided value', 'No isolated-margin recomputation', 'Freshness 400 ms'], evidence: ['paper:liquidation:venue'] },
    { id: 'voice-inspection', title: 'Voice-driven inspection', premise: 'A typed fallback exercises the same constrained intent grammar.',
      stage: 'PREPARED', primary: 'SHOW BTC HEDGE', details: [JSON.stringify(parseVoiceIntent('Show my BTC hedge')), 'Input source: TYPED', 'No authorization created'], evidence: ['paper:voice:typed'] },
    { id: 'repair-comparison', title: 'Repair comparison', premise: 'Only executable, inventory-safe operations remain eligible.',
      stage: 'PREPARED', primary: '1 executable · explicit selection required',
      details: comparison.alternatives.map(option => `${option.venue}: ${option.executable ? 'eligible' : option.blocks.join(', ')}`),
      evidence: ['paper:optimizer:eth'] },
    { id: 'partial-execution', title: 'Partial execution', premise: 'A bounded repair fills 0.002 of 0.004 ETH and terminates.',
      stage: 'PARTIAL', primary: '0.002 ETH residual exposure', details: ['Verified partial fill recorded', 'Fresh account quantities required', 'No automatic follow-up'], evidence: ['paper:execution:partial'] },
    { id: 'ambiguous-response', title: 'Ambiguous order response', premise: 'The exchange connection drops after durable submission intent.',
      stage: 'UNRESOLVED', primary: 'Outcome unknown · account locked', details: ['Client order ID retained', 'No blind retry', 'Reconcile order, fills and account after restart'], evidence: ['paper:execution:unknown'] },
    { id: 'verified-recovery', title: 'Verified recovery', premise: 'Fill evidence and a refreshed account independently agree.',
      stage: 'VERIFIED', primary: '100% match · zero net exposure', details: ['Approved 0.004 ETH', 'Filled 0.004 ETH', 'Spot 0.996 / short 0.996'], evidence: ['okx:4143910065639419905'] },
  ];
}
