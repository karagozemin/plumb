export const PAIR = 'btc-spot-btcusdt-short';
export const SYMBOL = 'BTCUSDT';
export const STALE_MS = 10_000;
export const SKEW_MS = 3_000;
export const TICKET_MS = 20_000;

export type Mode = 'paper' | 'demo';
export type Connection = 'CONNECTING' | 'FRESH' | 'STALE' | 'OFFLINE' | 'AUTH_ERROR';
export type FinancialState = 'FLAT' | 'BALANCED' | 'SHORT_EXCESS' | 'SPOT_EXCESS' | 'UNSUPPORTED' | 'UNKNOWN';
export type ExecutionState = 'SUBMITTING' | 'ACCEPTED' | 'VERIFYING' | 'PARTIAL' | 'VERIFIED' |
  'RESIDUAL_EXPOSURE' | 'REJECTED' | 'CANCELLED' | 'UNKNOWN_OUTCOME';

export interface Instrument {
  step: string;
  priceStep?: string;
  minQty: string;
  maxMarketQty: string;
  minNotional: string;
  trading: boolean;
}

export interface Snapshot {
  mode: Mode;
  pairId: typeof PAIR;
  observedAt: number;
  spotObservedAt: number;
  perpObservedAt: number;
  priceObservedAt: number;
  ordersObservedAt: number;
  accountObservedAt: number;
  instrumentObservedAt: number;
  spotQty: string;
  shortQty: string;
  refPrice: string;
  askPrice: string;
  priceSource: 'ILLUSTRATIVE' | 'BYBIT_INDEX';
  positionIdx: 0;
  openOrders: string[];
  liabilities: string[];
  fingerprint: string;
  instrument: Instrument;
}

export interface Risk {
  state: FinancialState;
  netBtc: string | null;
  netUsdt: string | null;
  grossUsdt: string | null;
  matchedPct: string | null;
  mismatchPct: string | null;
  stressUsdt: string | null;
}

export interface Plan {
  qty: string;
  expectedNetBtc: string;
  expectedNetUsdt: string;
  estimatedOrderUsdt: string;
}

export interface Ticket extends Plan {
  id: string;
  mode: Mode;
  pairId: typeof PAIR;
  symbol: typeof SYMBOL;
  side: 'Buy';
  reduceOnly: true;
  createdAt: number;
  expiresAt: number;
  before: Snapshot;
  beforeRisk: Risk;
}

export interface Fill {
  id: string;
  qty: string;
  price: string;
  at: number;
  fee?: string;
  feeCurrency?: string;
}

export type OrderState = 'OPEN' | 'FILLED' | 'CANCELLED' | 'REJECTED' | 'UNKNOWN';
export interface OrderEvidence {
  orderId: string | null;
  state: OrderState;
  exchangeStatus: string | null;
  cumulativeQty: string;
  fills: Fill[];
  terminalAt: number | null;
}

export interface Execution {
  id: string;
  ticket: Ticket;
  linkId: string;
  orderId: string | null;
  state: ExecutionState;
  exchangeStatus: string | null;
  fills: Fill[];
  filledQty: string;
  startedAt: number;
  updatedAt: number;
  after: Snapshot | null;
  afterRisk: Risk | null;
  note: string;
}

export function unresolved(record: Pick<Execution, 'state'> | null): boolean {
  return record !== null && ['SUBMITTING', 'ACCEPTED', 'VERIFYING', 'PARTIAL', 'UNKNOWN_OUTCOME'].includes(record.state);
}

export interface HedgeStatus {
  mode: Mode;
  configured: boolean;
  canWrite: boolean;
  registered: boolean;
  connection: Connection;
  portfolioConnection?: Connection;
  risk: Risk;
  snapshot: Snapshot | null;
  snapshotAgeMs: number | null;
  reason: string | null;
  repairBlock: string | null;
  incident: string | null;
  stable: boolean;
  execution: Execution | null;
  preview: Ticket | null;
  tolerance: string;
  cap: string;
  serverTime: number;
}

export class PlumbError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 409) {
    super(message);
    this.name = 'PlumbError';
    this.code = code;
    this.status = status;
  }
}
