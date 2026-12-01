import { createHash, createHmac } from 'node:crypto';
import { D, decimal, positive } from '../shared/hedge.ts';
import { quoteReduceShort, quoteReduceSpot } from '../shared/liquidity.ts';
import type { ExecutionBounds, OrderBook, ReduceShortQuote, ReduceSpotQuote } from '../shared/liquidity.ts';
import { measureAssignedHedge } from '../shared/portfolio.ts';
import type { AuthenticatedHedgeRead } from '../shared/portfolio.ts';
import { definition } from '../shared/registry.ts';
import type { HedgeAssignment, HedgeDefinition } from '../shared/registry.ts';
import type { Fill, Instrument, OrderEvidence, OrderState } from '../shared/types.ts';
import { PlumbError } from '../shared/types.ts';
import type { V2ExecutionVenue } from '../shared/v2-execution.ts';
import type { AccountExecutionEvidence } from '../shared/events.ts';
import type { V3VenueRiskObservation } from '../shared/v3-risk.ts';

export const OKX_DEMO_HOST = 'https://openapi.okx.com';

type JsonObject = Record<string, unknown>;
type Fetch = typeof fetch;
type Params = Record<string, string>;

interface Wire {
  data: JsonObject[];
  at: number;
}

interface ContractSpec {
  instrument: Instrument;
  face: string;
  instId: string;
}

const TERMINAL: Readonly<Record<string, OrderState>> = {
  filled: 'FILLED', canceled: 'CANCELLED', mmp_canceled: 'CANCELLED', rejected: 'REJECTED',
};

function invalid(): never {
  throw new PlumbError('MALFORMED_DATA', 'OKX returned an unexpected response.', 502);
}

function unsupported(message: string): never {
  throw new PlumbError('UNSUPPORTED_ACCOUNT', message);
}

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as JsonObject;
}

function text(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  return value;
}

function safeId(value: unknown): string {
  const result = text(value);
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(result)) return invalid();
  return result;
}

function timestamp(value: unknown): number {
  const result = text(value);
  if (!/^\d{10,16}$/.test(result) || !Number.isSafeInteger(Number(result))) return invalid();
  return Number(result);
}

function one(data: JsonObject[]): JsonObject {
  if (data.length !== 1) return invalid();
  return data[0]!;
}

function okxSpot(pair: HedgeDefinition): string {
  return `${pair.asset}-${pair.quote}`;
}

function okxSwap(pair: HedgeDefinition): string {
  return `${pair.asset}-${pair.quote}-SWAP`;
}

function clientId(linkId: string): string {
  if (!/^plumb2-[a-f0-9]{29}$/.test(linkId)) return invalid();
  return `p2${linkId.slice(7)}`;
}

export function okxContractOrderSize(baseQty: string, face: string, baseStep: string): string {
  const base = new D(positive(baseQty));
  const step = new D(positive(baseStep));
  if (!base.div(step).isInteger()) {
    throw new PlumbError('QUANTITY_LIMIT', 'The base-asset repair is not aligned to the OKX contract lot size.');
  }
  return base.div(positive(face)).toFixed();
}

export function okxContractInstrument(row: JsonObject, pair: HedgeDefinition): ContractSpec {
  const instId = okxSwap(pair);
  if (row.instId !== instId || row.instType !== 'SWAP' || row.ctType !== 'linear' || row.state !== 'live' ||
      row.settleCcy !== pair.quote || row.ctValCcy !== pair.asset) {
    unsupported(`${instId} is outside PLUMB's supported linear perpetual configuration.`);
  }
  const face = positive(row.ctVal);
  const lot = positive(row.lotSz);
  const minimum = positive(row.minSz);
  const maximum = positive(row.maxLmtSz);
  positive(row.ctMult);
  const instrument = {
    step: new D(lot).times(face).toFixed(),
    priceStep: positive(row.tickSz),
    minQty: new D(minimum).times(face).toFixed(),
    maxMarketQty: new D(maximum).times(face).toFixed(),
    // OKX expresses the minimum through minSz rather than a separate quote-notional field.
    minNotional: '0.000000000000000001',
    trading: true,
  };
  if (new D(instrument.minQty).gt(instrument.maxMarketQty)) return invalid();
  return { instrument, face, instId };
}

export function okxSpotInstrument(row: JsonObject, pair: HedgeDefinition): Instrument {
  const instId = okxSpot(pair);
  if (row.instId !== instId || row.instType !== 'SPOT' || row.state !== 'live' ||
      row.baseCcy !== pair.asset || row.quoteCcy !== pair.quote) {
    unsupported(`${instId} is outside PLUMB's supported spot configuration.`);
  }
  const step = positive(row.lotSz);
  const minQty = positive(row.minSz);
  const maxMarketQty = positive(row.maxLmtSz);
  if (new D(minQty).gt(maxMarketQty)) return invalid();
  return { step, priceStep: positive(row.tickSz), minQty, maxMarketQty,
    minNotional: '0.000000000000000001', trading: true };
}

export function okxWallet(balance: JsonObject, asset: string): string {
  if (!Array.isArray(balance.details)) return invalid();
  let result: string | null = null;
  for (const value of balance.details) {
    const row = object(value);
    const liabilities = ['liab', 'crossLiab', 'isoLiab', 'uplLiab', 'borrowFroz']
      .map(field => decimal(row[field] === '' || row[field] === undefined ? '0' : row[field], true));
    if (liabilities.some(amount => !new D(amount).isZero())) {
      unsupported('The OKX trading account reports borrowing or liabilities.');
    }
    if (row.ccy !== asset) continue;
    if (result !== null) return invalid();
    result = decimal(row.cashBal, true);
    const restricted = ['frozenBal', 'ordFrozen', 'fixedBal', 'spotInUseAmt', 'clSpotInUseAmt']
      .map(field => decimal(row[field] === '' || row[field] === undefined ? '0' : row[field], true));
    if (new D(result).lt(0) || restricted.some(amount => !new D(amount).isZero())) {
      unsupported(`${asset} is frozen, pledged, reserved by orders, or used for portfolio hedging.`);
    }
  }
  return result ?? '0';
}

export function okxShortPosition(data: JsonObject[], spec: ContractSpec): string {
  if (data.length > 1) unsupported(`Only one net ${spec.instId} position is supported.`);
  const row = data[0];
  if (!row) return '0';
  if (row.instId !== spec.instId || row.instType !== 'SWAP' || row.posSide !== 'net' ||
      !['cross', 'isolated'].includes(text(row.mgnMode))) {
    unsupported(`PLUMB requires a net-mode ${spec.instId} perpetual position.`);
  }
  const contracts = new D(decimal(row.pos, true));
  if (contracts.isZero()) return '0';
  if (contracts.isPositive()) unsupported(`PLUMB requires ${spec.instId} to be short, not long.`);
  return contracts.abs().times(spec.face).toFixed();
}

export function okxBook(row: JsonObject, symbol: string, face = '1', receivedAt = Date.now()): OrderBook {
  if (!Array.isArray(row.bids) || !Array.isArray(row.asks)) return invalid();
  const observedAt = timestamp(row.ts);
  if (receivedAt - observedAt > 2_000 || observedAt - receivedAt > 5_000) {
    throw new PlumbError('STALE_BOOK', 'OKX order-book data is outside the accepted freshness window.');
  }
  const side = (values: unknown[]): { price: string; qty: string }[] => values.map(value => {
    if (!Array.isArray(value) || value.length < 2) return invalid();
    return { price: positive(value[0]), qty: new D(positive(value[1])).times(face).toFixed() };
  });
  return { symbol, observedAt, bids: side(row.bids), asks: side(row.asks) };
}

export class OkxDemo implements V2ExecutionVenue {
  readonly identity: string;
  private readonly credentials: { key: string; secret: string; passphrase: string };
  private readonly transport: Fetch;
  private blockedUntil = 0;
  private readonly approvedContracts = new Map<string, ContractSpec>();

  constructor(key: string, secret: string, passphrase: string, transport = fetch) {
    if (!key || !secret || !passphrase) throw new PlumbError('AUTH_ERROR', 'Configure all OKX Demo credentials.', 401);
    this.credentials = { key, secret, passphrase };
    this.identity = createHash('sha256').update(key).digest('hex');
    this.transport = transport;
  }

  private async request(path: string, params: Params = {}, body?: JsonObject, signed = true): Promise<Wire> {
    if (Date.now() < this.blockedUntil) throw new PlumbError('RATE_LIMIT', 'Waiting before the next OKX request.', 503);
    const query = new URLSearchParams(params).toString();
    const requestPath = path + (query ? `?${query}` : '');
    const rawBody = body ? JSON.stringify(body) : '';
    const headers = new Headers({ 'Content-Type': 'application/json', 'x-simulated-trading': '1' });
    if (signed) {
      const at = new Date().toISOString();
      const signature = createHmac('sha256', this.credentials.secret)
        .update(at + (body ? 'POST' : 'GET') + requestPath + rawBody).digest('base64');
      headers.set('OK-ACCESS-KEY', this.credentials.key);
      headers.set('OK-ACCESS-SIGN', signature);
      headers.set('OK-ACCESS-TIMESTAMP', at);
      headers.set('OK-ACCESS-PASSPHRASE', this.credentials.passphrase);
    }
    let response: Response;
    try {
      response = await this.transport(OKX_DEMO_HOST + requestPath, {
        method: body ? 'POST' : 'GET', headers, body: body ? rawBody : undefined, redirect: 'error',
        signal: body ? undefined : AbortSignal.timeout(2_800),
      });
    } catch {
      throw new PlumbError('AMBIGUOUS_TRANSPORT', 'OKX request outcome is unknown.', 502);
    }
    let envelope: JsonObject | null = null;
    try { envelope = object(await response.json()); } catch { /* Classified below from HTTP status. */ }
    const code = envelope && typeof envelope.code === 'string' ? envelope.code : null;
    const authCodes = ['50101', '50102', '50105', '50106', '50110', '50111', '50113', '50114', '50119', '50120', '50123'];
    if (code && authCodes.includes(code)) {
      throw new PlumbError('AUTH_ERROR', `Check the OKX Demo key, passphrase, permissions, region and system clock (code ${code}).`, 401);
    }
    if (response.status === 429 || code === '50011' || code === '50040') {
      this.blockedUntil = Date.now() + 10_000;
      throw new PlumbError('RATE_LIMIT', 'OKX rate limit reached.', 503);
    }
    if (!response.ok) {
      if (body && response.status >= 500) {
        throw new PlumbError('AMBIGUOUS_TRANSPORT', `OKX write returned HTTP ${response.status}.`, 502);
      }
      if (body && code) throw new PlumbError('EXCHANGE_REJECTED', `OKX rejected the order (code ${code}).`);
      if (body) throw new PlumbError('AMBIGUOUS_TRANSPORT', `OKX write returned HTTP ${response.status}.`, 502);
      throw new PlumbError('VENUE_ERROR', `OKX returned HTTP ${response.status}.`, 502);
    }
    if (!envelope || code === null) return invalid();
    if (code !== '0') {
      if (body && /^5(1|2)/.test(code)) throw new PlumbError('EXCHANGE_REJECTED', `OKX rejected the order (code ${code}).`);
      throw new PlumbError('VENUE_ERROR', `OKX returned error code ${code}.`, 502);
    }
    if (!Array.isArray(envelope.data)) return invalid();
    return { data: envelope.data.map(object), at: Date.now() };
  }

  private bound(assignment: HedgeAssignment): HedgeDefinition {
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'okx-demo' ||
        assignment.accountId !== this.identity) {
      throw new PlumbError('SOURCE_MISMATCH', 'The hedge assignment is not bound to this OKX Demo account.');
    }
    return definition(assignment.pairId);
  }

  private async contract(pair: HedgeDefinition): Promise<ContractSpec> {
    return okxContractInstrument(one((await this.request('/api/v5/public/instruments', {
      instType: 'SWAP', instId: okxSwap(pair),
    }, undefined, false)).data), pair);
  }

  async readAssignedHedges(assignments: readonly HedgeAssignment[]): Promise<AuthenticatedHedgeRead[]> {
    if (!assignments.length) return [];
    const pairs = assignments.map(assignment => ({ assignment, pair: this.bound(assignment) }));
    const [config, balance, ...wires] = await Promise.all([
      this.request('/api/v5/account/config'),
      this.request('/api/v5/account/balance'),
      ...pairs.flatMap(({ pair }) => [
        this.request('/api/v5/account/positions', { instId: okxSwap(pair) }),
        this.request('/api/v5/market/ticker', { instId: okxSwap(pair) }, undefined, false),
        this.request('/api/v5/public/instruments', { instType: 'SWAP', instId: okxSwap(pair) }, undefined, false),
      ]),
    ]);
    const account = one(config.data);
    if (account.posMode !== 'net_mode' || text(account.acctLv) !== '2') {
      unsupported('OKX must use Futures account mode with net positions so spot repairs remain cash-only.');
    }
    const wallet = one(balance.data);
    const times = [config, balance, ...wires].map(value => value.at);
    if (Math.max(...times) - Math.min(...times) > 3_000) {
      throw new PlumbError('STALE_DATA', 'OKX portfolio reads arrived too far apart.');
    }
    return pairs.map(({ assignment, pair }, index) => {
      const position = wires[index * 3]!;
      const ticker = wires[index * 3 + 1]!;
      const filters = wires[index * 3 + 2]!;
      const spec = okxContractInstrument(one(filters.data), pair);
      const price = one(ticker.data);
      if (price.instId !== spec.instId) return invalid();
      const observedPriceAt = timestamp(price.ts);
      if (ticker.at - observedPriceAt > 10_000 || observedPriceAt - ticker.at > 5_000) {
        throw new PlumbError('STALE_DATA', 'OKX ticker is outside the accepted freshness window.');
      }
      return {
        observation: {
          assignmentId: assignment.id, environment: assignment.environment,
          spotQty: okxWallet(wallet, pair.asset), shortQty: okxShortPosition(position.data, spec),
          refPrice: positive(price.last), spotObservedAt: balance.at, shortObservedAt: position.at,
          priceObservedAt: observedPriceAt, instrumentObservedAt: filters.at, connection: 'FRESH', supported: true,
        },
        instrument: spec.instrument,
        contract: { basePerContract: spec.face, baseQuantityStep: spec.instrument.step },
      };
    });
  }

  async readV3RiskObservation(assignment: HedgeAssignment): Promise<V3VenueRiskObservation> {
    const pair = this.bound(assignment);
    const spotId = okxSpot(pair);
    const swapId = okxSwap(pair);
    const [spotWire, swapWire, fundingWire, positionWire] = await Promise.all([
      this.request('/api/v5/market/ticker', { instId: spotId }, undefined, false),
      this.request('/api/v5/market/ticker', { instId: swapId }, undefined, false),
      this.request('/api/v5/public/funding-rate', { instId: swapId }, undefined, false),
      this.request('/api/v5/account/positions', { instId: swapId }),
    ]);
    const spot = one(spotWire.data);
    const swap = one(swapWire.data);
    const funding = one(fundingWire.data);
    if (spot.instId !== spotId || swap.instId !== swapId || funding.instId !== swapId) return invalid();
    const fundingAt = timestamp(funding.fundingTime);
    const nextFundingAt = funding.nextFundingTime === '' || funding.nextFundingTime === undefined
      ? null : timestamp(funding.nextFundingTime);
    const intervalHours = nextFundingAt !== null && nextFundingAt > fundingAt
      ? (nextFundingAt - fundingAt) / 3_600_000 : null;
    if (intervalHours !== null && (!Number.isFinite(intervalHours) || intervalHours > 24)) return invalid();
    if (positionWire.data.length > 1) unsupported(`Only one net ${swapId} position can supply liquidation context.`);
    const position = positionWire.data[0];
    let liquidation: V3VenueRiskObservation['liquidation'] = null;
    if (position) {
      if (position.instId !== swapId || position.posSide !== 'net') return invalid();
      const mode = text(position.mgnMode);
      if (!['isolated', 'cross'].includes(mode)) unsupported(`Unsupported OKX margin mode for ${swapId}.`);
      liquidation = {
        liquidationPrice: position.liqPx === '' || position.liqPx === undefined ? null : positive(position.liqPx),
        markPrice: position.markPx === '' || position.markPx === undefined ? positive(swap.last) : positive(position.markPx),
        observedAt: positionWire.at, source: 'OKX_DEMO_ACCOUNT_POSITION',
        marginMode: mode === 'isolated' ? 'ISOLATED' : 'CROSS',
      };
    }
    return {
      spotPrice: { price: positive(spot.last), observedAt: timestamp(spot.ts), source: 'OKX_SPOT_TICKER' },
      perpetualPrice: { price: positive(swap.last), observedAt: timestamp(swap.ts), source: 'OKX_SWAP_TICKER' },
      funding: { rate: decimal(funding.fundingRate, true), intervalHours, nextFundingAt,
        observedAt: fundingWire.at, source: 'OKX_PUBLIC_FUNDING_RATE', kind: 'CURRENT' },
      liquidation,
    };
  }

  async executionEvidence(assignment: HedgeAssignment, startedAt: number,
    endedAt = Date.now()): Promise<AccountExecutionEvidence[]> {
    const pair = this.bound(assignment);
    if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(endedAt) || startedAt > endedAt ||
        endedAt - startedAt > 86_400_000) {
      throw new PlumbError('INVALID_REQUEST', 'Execution evidence requires a valid interval within one day.');
    }
    const spec = await this.contract(pair);
    const scopes = [
      { instType: 'SPOT', instId: okxSpot(pair), market: 'SPOT' as const, symbol: pair.spotSymbol },
      { instType: 'SWAP', instId: okxSwap(pair), market: 'LINEAR_PERPETUAL' as const, symbol: pair.shortSymbol },
    ];
    const wires = await Promise.all(scopes.map(scope => this.request('/api/v5/trade/fills-history', {
      instType: scope.instType, instId: scope.instId, begin: String(startedAt), end: String(endedAt), limit: '100',
    })));
    const seen = new Set<string>();
    return wires.flatMap((wire, index) => {
      if (wire.data.length >= 100) {
        throw new PlumbError('INCOMPLETE_DATA', 'OKX execution evidence exceeds the bounded observation scope.', 502);
      }
      const scope = scopes[index]!;
      return wire.data.map(row => {
        if (row.instId !== scope.instId || !['buy', 'sell'].includes(text(row.side))) return invalid();
        const at = timestamp(row.ts);
        if (at < startedAt || at > endedAt + 5_000) return invalid();
        const evidenceId = `${scope.instType.toLowerCase()}-${safeId(row.tradeId)}`;
        if (seen.has(evidenceId)) return invalid();
        seen.add(evidenceId);
        const raw = positive(row.fillSz);
        return {
          id: evidenceId, environment: assignment.environment, venue: assignment.venue,
          accountId: assignment.accountId, market: scope.market, symbol: scope.symbol,
          side: text(row.side) === 'buy' ? 'Buy' as const : 'Sell' as const,
          status: 'FILLED' as const,
          filledQty: scope.instType === 'SWAP' ? new D(raw).times(spec.face).toFixed() : raw,
          executedAt: at, orderId: safeId(row.ordId),
        };
      });
    });
  }

  async repairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; quote: ReduceShortQuote;
  }> {
    const pair = this.bound(assignment);
    const [reads, filters, bookWire, pending] = await Promise.all([
      this.readAssignedHedges([assignment]),
      this.request('/api/v5/public/instruments', { instType: 'SWAP', instId: okxSwap(pair) }, undefined, false),
      this.request('/api/v5/market/books', { instId: okxSwap(pair), sz: '50' }, undefined, false),
      this.request('/api/v5/trade/orders-pending', { instType: 'SWAP', instId: okxSwap(pair) }),
    ]);
    if (pending.data.length) throw new PlumbError('CONFLICTING_ORDER', `Resolve open ${okxSwap(pair)} orders before repair.`);
    const read = reads[0];
    if (!read) return invalid();
    const spec = okxContractInstrument(one(filters.data), pair);
    const risk = measureAssignedHedge(assignment, read.observation, [], Date.now());
    if (risk.state !== 'SHORT_EXCESS' || !risk.targetMismatchQty || !risk.netQuantity) {
      throw new PlumbError('NO_REPAIR', 'This assignment does not have executable excess short exposure.');
    }
    const step = new D(spec.instrument.step);
    const qty = new D(risk.targetMismatchQty).div(step).floor().times(step);
    if (qty.isZero()) throw new PlumbError('BELOW_MINIMUM', 'The mismatch is below one OKX contract.');
    this.approvedContracts.set(assignment.id, spec);
    return { read, quote: quoteReduceShort({
      symbol: spec.instId, qty: qty.toFixed(), beforeNetQty: risk.netQuantity,
      referencePrice: read.observation.refPrice, feeBps, instrument: spec.instrument,
      book: okxBook(one(bookWire.data), spec.instId, spec.face, bookWire.at), bounds, now: Date.now(),
    }) };
  }

  async spotRepairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; instrument: Instrument; quote: ReduceSpotQuote;
  }> {
    const pair = this.bound(assignment);
    const instId = okxSpot(pair);
    const [reads, filters, tickerWire, bookWire, pending] = await Promise.all([
      this.readAssignedHedges([assignment]),
      this.request('/api/v5/public/instruments', { instType: 'SPOT', instId }, undefined, false),
      this.request('/api/v5/market/ticker', { instId }, undefined, false),
      this.request('/api/v5/market/books', { instId, sz: '50' }, undefined, false),
      this.request('/api/v5/trade/orders-pending', { instType: 'SPOT', instId }),
    ]);
    if (pending.data.length) throw new PlumbError('CONFLICTING_ORDER', `Resolve open ${instId} orders before repair.`);
    const read = reads[0];
    if (!read) return invalid();
    const instrument = okxSpotInstrument(one(filters.data), pair);
    const ticker = one(tickerWire.data);
    if (ticker.instId !== instId) return invalid();
    return { read, instrument, quote: quoteReduceSpot({
      symbol: instId, spotQty: read.observation.spotQty, shortQty: read.observation.shortQty,
      targetRatio: assignment.targetRatio, reservedSpotQty: assignment.reservedSpotQty,
      referencePrice: positive(ticker.last), feeBps, instrument,
      book: okxBook(one(bookWire.data), instId, '1', bookWire.at), bounds, now: Date.now(),
    }) };
  }

  private async submit(body: JsonObject, expectedClientId: string): Promise<string> {
    const row = one((await this.request('/api/v5/trade/order', {}, body)).data);
    const code = text(row.sCode);
    if (code !== '0') throw new PlumbError('EXCHANGE_REJECTED', `OKX rejected the order (code ${code}).`);
    if (row.clOrdId !== expectedClientId) return invalid();
    return safeId(row.ordId);
  }

  async submitAssignedReduceShort(assignment: HedgeAssignment, qty: string, linkId: string,
    _maxSlippageBps: string, priceBound: string): Promise<string> {
    const pair = this.bound(assignment);
    const spec = this.approvedContracts.get(assignment.id);
    if (!spec || spec.instId !== okxSwap(pair)) throw new PlumbError('CHANGED_SNAPSHOT', 'The approved OKX contract snapshot is unavailable.');
    const clOrdId = clientId(linkId);
    return this.submit({ instId: spec.instId, tdMode: 'cross', clOrdId, side: 'buy', posSide: 'net',
      ordType: 'ioc', px: positive(priceBound),
      sz: okxContractOrderSize(qty, spec.face, spec.instrument.step), reduceOnly: true }, clOrdId);
  }

  async submitAssignedSpotReduction(assignment: HedgeAssignment, qty: string, linkId: string,
    _maxSlippageBps: string, priceFloor: string): Promise<string> {
    const pair = this.bound(assignment);
    const clOrdId = clientId(linkId);
    return this.submit({ instId: okxSpot(pair), tdMode: 'cash', clOrdId, side: 'sell', ordType: 'ioc',
      px: positive(priceFloor), sz: positive(qty) }, clOrdId);
  }

  private async evidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    derivative: boolean): Promise<OrderEvidence> {
    const pair = this.bound(assignment);
    const instId = derivative ? okxSwap(pair) : okxSpot(pair);
    const clOrdId = clientId(linkId);
    const order = one((await this.request('/api/v5/trade/order', { instId, clOrdId })).data);
    if (order.instId !== instId || order.clOrdId !== clOrdId || order.side !== (derivative ? 'buy' : 'sell') ||
        (derivative && (order.posSide !== 'net' || order.reduceOnly !== 'true' && order.reduceOnly !== true))) return invalid();
    const actualId = safeId(order.ordId);
    if (orderId && actualId !== orderId) return invalid();
    const spec = derivative ? await this.contract(pair) : null;
    const fillsWire = await this.request('/api/v5/trade/fills-history', {
      instType: derivative ? 'SWAP' : 'SPOT', instId, ordId: actualId, limit: '100',
    });
    const fills = fillsWire.data.map((row): Fill => {
      if (row.instId !== instId || row.ordId !== actualId || row.side !== (derivative ? 'buy' : 'sell')) return invalid();
      const size = positive(row.fillSz);
      return { id: safeId(row.tradeId), qty: derivative ? new D(size).times(spec!.face).toFixed() : size,
        price: positive(row.fillPx), at: timestamp(row.ts),
        ...(row.fee !== undefined && row.fee !== '' ? { fee: decimal(row.fee, true) } : {}),
        ...(row.feeCcy !== undefined && row.feeCcy !== '' ? { feeCurrency: text(row.feeCcy) } : {}),
      };
    });
    const stateText = text(order.state);
    const state = TERMINAL[stateText] ?? (['live', 'partially_filled'].includes(stateText) ? 'OPEN' : 'UNKNOWN');
    const accumulated = decimal(order.accFillSz);
    return { orderId: actualId, state, exchangeStatus: stateText,
      cumulativeQty: derivative ? new D(accumulated).times(spec!.face).toFixed() : accumulated,
      fills, terminalAt: state === 'OPEN' || state === 'UNKNOWN' ? null : timestamp(order.uTime) };
  }

  assignedOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    _startedAt: number): Promise<OrderEvidence> {
    return this.evidence(assignment, linkId, orderId, true);
  }

  assignedSpotOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    _startedAt: number): Promise<OrderEvidence> {
    return this.evidence(assignment, linkId, orderId, false);
  }
}
