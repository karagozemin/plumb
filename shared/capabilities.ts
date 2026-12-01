export type CapabilityLevel = 'VERIFIED_DEMO' | 'IMPLEMENTED_UNVERIFIED' | 'PUBLIC_ONLY' | 'UNAVAILABLE';

export interface VenueCapability {
  venue: 'Bybit' | 'OKX' | 'Binance' | 'Coinbase' | 'Interactive Brokers';
  publicMarketData: CapabilityLevel;
  authenticatedReads: CapabilityLevel;
  spotExecution: CapabilityLevel;
  derivativesExecution: CapabilityLevel;
  reduceOnly: CapabilityLevel;
  funding: CapabilityLevel;
  liquidation: CapabilityLevel;
  fillReconciliation: CapabilityLevel;
  sandbox: string;
  evidence: string;
}

export const VENUE_CAPABILITIES: readonly VenueCapability[] = Object.freeze([
  { venue: 'Bybit', publicMarketData: 'VERIFIED_DEMO', authenticatedReads: 'VERIFIED_DEMO', spotExecution: 'VERIFIED_DEMO',
    derivativesExecution: 'VERIFIED_DEMO', reduceOnly: 'VERIFIED_DEMO', funding: 'UNAVAILABLE', liquidation: 'UNAVAILABLE',
    fillReconciliation: 'VERIFIED_DEMO', sandbox: 'Bybit Demo Trading', evidence: 'docs/evidence/bybit-run.json' },
  { venue: 'OKX', publicMarketData: 'VERIFIED_DEMO', authenticatedReads: 'VERIFIED_DEMO', spotExecution: 'VERIFIED_DEMO',
    derivativesExecution: 'VERIFIED_DEMO', reduceOnly: 'VERIFIED_DEMO', funding: 'VERIFIED_DEMO', liquidation: 'VERIFIED_DEMO',
    fillReconciliation: 'VERIFIED_DEMO', sandbox: 'OKX Demo Trading',
    evidence: 'docs/evidence/okx-run.json, docs/evidence/v3-final-readonly.json and docs/evidence/v3-okx-demo-recovery.json' },
  { venue: 'Binance', publicMarketData: 'UNAVAILABLE', authenticatedReads: 'UNAVAILABLE', spotExecution: 'UNAVAILABLE',
    derivativesExecution: 'UNAVAILABLE', reduceOnly: 'UNAVAILABLE', funding: 'UNAVAILABLE', liquidation: 'UNAVAILABLE',
    fillReconciliation: 'UNAVAILABLE', sandbox: 'Not integrated', evidence: 'No PLUMB adapter or authenticated evidence.' },
  { venue: 'Coinbase', publicMarketData: 'UNAVAILABLE', authenticatedReads: 'UNAVAILABLE', spotExecution: 'UNAVAILABLE',
    derivativesExecution: 'UNAVAILABLE', reduceOnly: 'UNAVAILABLE', funding: 'UNAVAILABLE', liquidation: 'UNAVAILABLE',
    fillReconciliation: 'UNAVAILABLE', sandbox: 'Not integrated', evidence: 'No PLUMB adapter or authenticated evidence.' },
  { venue: 'Interactive Brokers', publicMarketData: 'UNAVAILABLE', authenticatedReads: 'UNAVAILABLE', spotExecution: 'UNAVAILABLE',
    derivativesExecution: 'UNAVAILABLE', reduceOnly: 'UNAVAILABLE', funding: 'UNAVAILABLE', liquidation: 'UNAVAILABLE',
    fillReconciliation: 'UNAVAILABLE', sandbox: 'Not integrated', evidence: 'No PLUMB adapter or paper evidence.' },
]);
