import { createHash, createHmac } from 'node:crypto';
import { decimal, D, positive } from '../shared/hedge.ts';
import { PAIR, PlumbError, SYMBOL } from '../shared/types.ts';
import type { VenueAdapter } from '../shared/adapter.ts';
import type { Fill, Instrument, OrderEvidence, OrderState, Snapshot } from '../shared/types.ts';
import type { PaperPrice } from '../shared/paper.ts';
import { definition } from '../shared/registry.ts';
import type { HedgeAsset, HedgeAssignment, HedgeDefinition } from '../shared/registry.ts';
import type { AuthenticatedHedgeRead } from '../shared/portfolio.ts';
import type { AccountExecutionEvidence } from '../shared/events.ts';
import { quoteReduceShort, quoteReduceSpot } from '../shared/liquidity.ts';
import type { ExecutionBounds, OrderBook, ReduceShortQuote, ReduceSpotQuote } from '../shared/liquidity.ts';
import { measureAssignedHedge } from '../shared/portfolio.ts';

export const DEMO_HOST = 'https://api-demo.bybit.com';
const PUBLIC_HOST = 'https://api.bybit.com';
const AUTH_CODES = new Set([10002, 10003, 10004, 10005, 10007, 10009, 10010, 10024, 10027, 33004, -2015]);
const REJECT_CODES = new Set([10001, 10003, 10004, 10005, 110003, 110007, 110017, 110032, 110094]);
const TERMINALS: Readonly<Record<string, OrderState>> = {
  Filled: 'FILLED', Cancelled: 'CANCELLED', PartiallyFilledCanceled: 'CANCELLED',
  Deactivated: 'CANCELLED', Rejected: 'REJECTED',
};

type ObjectValue = Record<string, unknown>;
type Fetch = typeof fetch;
type Params = Record<string, string>;
interface Wire { result: ObjectValue; at: number }

function invalid(): never {
  throw new PlumbError('MALFORMED_DATA', 'Bybit returned an unexpected response.', 502);
}

function unsupported(message: string): never {
  throw new PlumbError('UNSUPPORTED_ACCOUNT', message);
}

function object(value: unknown): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as ObjectValue;
}

function text(value: unknown): string {
  if (typeof value !== 'string') return invalid();
  return value;
}

function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value)) return invalid();
  return value;
}

function time(value: unknown): number {
  const raw = text(value);
  if (!/^\d{10,14}$/.test(raw) || !Number.isSafeInteger(Number(raw))) return invalid();
  return Number(raw);
}

function rows(result: ObjectValue, category?: string): ObjectValue[] {
  if ((category && result.category !== category) || !Array.isArray(result.list)) return invalid();
  return result.list.map(object);
}

function complete(result: ObjectValue): void {
  if (result.nextPageCursor !== undefined && text(result.nextPageCursor)) {
    unsupported('This account has more records than the supported observation scope.');
  }
}

function isPositionPlaceholder(row: ObjectValue, symbol: string, earlier: ObjectValue[]): boolean {
  // The symbol-scoped endpoint emitted this empty row on the live cursor's final page.
  return row.symbol === symbol && row.positionIdx === 0 && row.size === '0' &&
    row.side === '' && row.positionStatus === '' && row.updatedTime === '' && row.seq === -1 &&
    earlier.some(position => position.symbol === symbol && position.positionIdx === 0);
}

function sameSymbol(row: ObjectValue, symbol = SYMBOL): void {
  if (row.symbol !== symbol) invalid();
}

function withoutLiabilities(coin: ObjectValue): boolean {
  return [coin.spotBorrow, coin.borrowAmount, coin.accruedInterest].map(value => decimal(value, true))
    .every(value => new D(value).isZero());
}

export function wallet(result: ObjectValue, asset: HedgeAsset = 'BTC'): string {
  const [account, ...other] = rows(result);
  if (!account || other.length || account.accountType !== 'UNIFIED' || !Array.isArray(account.coin)) return invalid();
  let spot: string | null = null;
  for (const entry of account.coin) {
    const coin = object(entry);
    if (!withoutLiabilities(coin)) unsupported('The Unified account reports borrowing or accrued interest.');
    if (text(coin.coin) !== asset) continue;
    if (spot !== null) return invalid();
    spot = decimal(coin.walletBalance, true);
    const restricted = !new D(decimal(coin.locked)).isZero() || !new D(decimal(coin.spotHedgingQty)).isZero();
    if (typeof coin.marginCollateral !== 'boolean' || typeof coin.collateralSwitch !== 'boolean') return invalid();
    if (restricted || new D(spot).lt(0) || (new D(spot).gt(0) && coin.marginCollateral && coin.collateralSwitch)) {
      unsupported(`${asset} is locked, pledged, enabled as collateral, or held as a negative balance.`);
    }
  }
  // A validated unfiltered Unified wallet omits assets with zero equity and liabilities.
  return spot ?? '0';
}

export function shortPosition(result: ObjectValue, symbol = SYMBOL): string {
  const list = rows(result, 'linear');
  complete(result);
  if (list.length > 1) unsupported(`Only one-way ${symbol} perpetual positions are supported.`);
  const row = list[0];
  if (!row) return '0';
  sameSymbol(row, symbol);
  if (!Number.isInteger(row.positionIdx)) return invalid();
  if (row.positionIdx !== 0) unsupported(`Switch ${symbol} to one-way position mode.`);
  const size = decimal(row.size);
  const side = text(row.side);
  if (new D(size).isZero() && (side === '' || side === 'None')) return '0';
  if (new D(size).isZero()) return invalid();
  if (side !== 'Sell' || row.positionStatus !== 'Normal' || row.isReduceOnly === true) {
    unsupported(`PLUMB requires a normal one-way ${symbol} short.`);
  }
  return size;
}

export function instrument(result: ObjectValue, pair: HedgeDefinition = definition(PAIR)): Instrument {
  const list = rows(result, 'linear');
  if (list.length !== 1) return invalid();
  const row = list[0]!;
  sameSymbol(row, pair.shortSymbol);
  const lot = object(row.lotSizeFilter);
  const price = object(row.priceFilter);
  if (row.contractType !== 'LinearPerpetual' || row.baseCoin !== pair.asset ||
      row.quoteCoin !== pair.quote || row.settleCoin !== pair.quote || row.status !== 'Trading') {
    unsupported(`${pair.shortSymbol} is outside the supported trading instrument configuration.`);
  }
  const step = positive(lot.qtyStep);
  const minQty = positive(lot.minOrderQty);
  const maxMarketQty = positive(lot.maxOrderQty);
  if (new D(minQty).gt(maxMarketQty) || new D(step).gt(maxMarketQty)) return invalid();
  return { step, priceStep: positive(price.tickSize), minQty, maxMarketQty,
    minNotional: positive(lot.minNotionalValue), trading: true };
}

export function spotInstrument(result: ObjectValue, pair: HedgeDefinition): Instrument {
  const list = rows(result, 'spot');
  if (list.length !== 1) return invalid();
  const row = list[0]!;
  sameSymbol(row, pair.spotSymbol);
  const lot = object(row.lotSizeFilter);
  const price = object(row.priceFilter);
  if (row.baseCoin !== pair.asset || row.quoteCoin !== pair.quote || row.status !== 'Trading') {
    unsupported(`${pair.spotSymbol} spot is outside the supported inventory configuration.`);
  }
  const step = positive(lot.basePrecision);
  const maxMarketQty = positive(lot.maxOrderQty);
  const minNotional = positive(lot.minOrderAmt);
  if (new D(step).gt(maxMarketQty)) return invalid();
  return { step, priceStep: positive(price.tickSize), minQty: step, maxMarketQty, minNotional, trading: true };
}

function accountMode(result: ObjectValue): string {
  if (!Number.isInteger(result.unifiedMarginStatus)) return invalid();
  if (![3, 4, 5, 6].includes(result.unifiedMarginStatus as number) || result.isMasterTrader !== false ||
      result.spotHedgingStatus !== 'OFF' || !['ISOLATED_MARGIN', 'REGULAR_MARGIN'].includes(text(result.marginMode))) {
    unsupported('Use a dedicated Unified demo account with regular or isolated margin and spot hedging off.');
  }
  return text(result.marginMode);
}

function noOtherPositions(wire: Wire, category: string, allowPair = false): void {
  complete(wire.result);
  for (const row of rows(wire.result, category)) {
    const symbol = id(row.symbol);
    if (new D(decimal(row.size)).gt(0) && (!allowPair || symbol !== SYMBOL)) {
      unsupported('Another derivative position is active on this dedicated demo account.');
    }
  }
}

function openIds(wire: Wire, category: string): string[] {
  return rows(wire.result, category).map(row => category + ':' + id(row.orderId));
}

function marketPrice(wire: Wire, symbol = SYMBOL): PaperPrice {
  const list = rows(wire.result, 'linear');
  if (list.length !== 1) return invalid();
  const row = list[0]!;
  sameSymbol(row, symbol);
  return { price: positive(row.indexPrice), ask: positive(row.ask1Price), at: wire.at };
}

export function orderBook(result: ObjectValue, pair: HedgeDefinition, receivedAt: number): OrderBook {
  if (result.s !== pair.shortSymbol || !Number.isSafeInteger(result.ts) || !Array.isArray(result.b) || !Array.isArray(result.a)) {
    return invalid();
  }
  const observedAt = result.ts as number;
  if (observedAt <= 0 || receivedAt < observedAt || receivedAt - observedAt > 2_000) {
    throw new PlumbError('STALE_BOOK', 'Bybit returned a stale order book.');
  }
  const levels = (value: unknown[]): { price: string; qty: string }[] => value.map(entry => {
    if (!Array.isArray(entry) || entry.length !== 2) return invalid();
    return { price: positive(entry[0]), qty: positive(entry[1]) };
  });
  return { symbol: pair.shortSymbol, observedAt, bids: levels(result.b), asks: levels(result.a) };
}

async function call(host: string, path: string, query: Params, transport: Fetch,
  credentials?: { key: string; secret: string }, body?: ObjectValue): Promise<Wire> {
  const search = new URLSearchParams(query).toString();
  const payload = body ? JSON.stringify(body) : search;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (credentials) {
    const timestamp = String(Date.now());
    const recv = '5000';
    headers['X-BAPI-API-KEY'] = credentials.key;
    headers['X-BAPI-TIMESTAMP'] = timestamp;
    headers['X-BAPI-RECV-WINDOW'] = recv;
    headers['X-BAPI-SIGN'] = createHmac('sha256', credentials.secret)
      .update(timestamp + credentials.key + recv + payload).digest('hex');
  }
  if (body) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await transport(host + path + (search ? '?' + search : ''), {
      method: body ? 'POST' : 'GET', body: body ? payload : undefined, headers,
      redirect: 'error', signal: AbortSignal.timeout(2_800), cache: 'no-store',
    });
  } catch {
    throw new PlumbError('OFFLINE', 'Bybit did not respond to the request.', 503);
  }
  if (response.status === 429 || response.status === 403) {
    throw new PlumbError('RATE_LIMIT', 'Bybit limited or declined requests. Waiting before the next read.', 503);
  }
  if (response.status === 401) throw new PlumbError('AUTH_ERROR', 'Check the Bybit Demo key and account permissions.', 401);
  if (!response.ok) throw new PlumbError('OFFLINE', 'Bybit returned an HTTP error.', 503);
  const envelope = object(await response.json().catch(() => invalid()));
  const at = Date.now();
  const code = envelope.retCode;
  if (typeof code !== 'number' || !Number.isInteger(code)) return invalid();
  if (code !== 0) {
    if (body && REJECT_CODES.has(code)) throw new PlumbError('EXCHANGE_REJECTED', `Bybit rejected the order (code ${code}).`);
    if (AUTH_CODES.has(code)) throw new PlumbError('AUTH_ERROR', `Check the Bybit Demo key, permissions and system clock (code ${code}).`, 401);
    if ([10006, 10429, 20003].includes(code)) throw new PlumbError('RATE_LIMIT', 'Bybit rate limit reached.', 503);
    throw new PlumbError('VENUE_ERROR', `Bybit returned error code ${code}.`, 502);
  }
  if (envelope.time !== undefined && (typeof envelope.time !== 'number' || !Number.isSafeInteger(envelope.time))) return invalid();
  if (typeof envelope.time === 'number' && (at - envelope.time > 10_000 || envelope.time - at > 5_000)) {
    throw new PlumbError('STALE_DATA', 'Bybit response time is outside the accepted window.');
  }
  return { result: object(envelope.result), at };
}

export function publicTicker(): Promise<PaperPrice> {
  return call(PUBLIC_HOST, '/v5/market/tickers', { category: 'linear', symbol: SYMBOL }, fetch).then(marketPrice);
}

export class BybitDemo implements VenueAdapter {
  readonly mode = 'demo' as const;
  readonly identity: string;
  private readonly credentials: { key: string; secret: string };
  private readonly transport: Fetch;
  private blockedUntil = 0;

  constructor(key: string, secret: string, transport = fetch) {
    if (!key || !secret) throw new PlumbError('AUTH_ERROR', 'Configure both Demo Trading credentials.', 401);
    this.credentials = { key, secret };
    this.identity = createHash('sha256').update(key).digest('hex');
    this.transport = transport;
  }

  private async request(path: string, params: Params, body?: ObjectValue, signed = true): Promise<Wire> {
    if (Date.now() < this.blockedUntil) throw new PlumbError('RATE_LIMIT', 'Waiting before the next Bybit request.', 503);
    try {
      return await call(DEMO_HOST, path, params, this.transport, signed ? this.credentials : undefined, body);
    } catch (error) {
      if (error instanceof PlumbError && error.code === 'RATE_LIMIT') this.blockedUntil = Date.now() + 10_000;
      throw error;
    }
  }

  private async paged(path: string, params: Params, category: string): Promise<Wire> {
    let page = await this.request(path, params);
    const at = page.at;
    const list = rows(page.result, category);
    const cursors = new Set<string>();
    while (page.result.nextPageCursor !== undefined && text(page.result.nextPageCursor)) {
      let cursor: string;
      // Bybit returns an escaped query value. URLSearchParams will encode it again.
      try { cursor = decodeURIComponent(text(page.result.nextPageCursor)); }
      catch { return invalid(); }
      if (cursors.has(cursor) || cursors.size >= 4) {
        throw new PlumbError('INCOMPLETE_DATA', 'Bybit pagination did not return a complete observation.', 502);
      }
      cursors.add(cursor);
      page = await this.request(path, { ...params, cursor });
      if (page.at - at > 3_000) throw new PlumbError('STALE_DATA', 'Bybit pages arrived too far apart.');
      const next = rows(page.result, category);
      const positionSymbol = path === '/v5/position/list' ? params.symbol : undefined;
      list.push(...(positionSymbol ? next.filter(row => !isPositionPlaceholder(row, positionSymbol, list)) : next));
    }
    return { at, result: { category, list, nextPageCursor: '' } };
  }

  async read(): Promise<Snapshot> {
    const linear = { category: 'linear', symbol: SYMBOL };
    const scopes: Params[] = [
      { category: 'spot' }, { category: 'linear', baseCoin: 'BTC' },
      { category: 'inverse', baseCoin: 'BTC' }, { category: 'option', baseCoin: 'BTC' },
    ];
    const responses = await Promise.allSettled([
      this.request('/v5/account/info', {}),
      this.request('/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
      this.paged('/v5/position/list', linear, 'linear'),
      this.request('/v5/market/tickers', linear, undefined, false),
      this.request('/v5/market/instruments-info', linear, undefined, false),
      this.paged('/v5/position/list', { category: 'linear', settleCoin: 'USDT', limit: '200' }, 'linear'),
      this.paged('/v5/position/list', { category: 'linear', settleCoin: 'USDC', limit: '200' }, 'linear'),
      this.paged('/v5/position/list', { category: 'inverse', settleCoin: 'BTC', limit: '200' }, 'inverse'),
      this.paged('/v5/position/list', { category: 'option', baseCoin: 'BTC', limit: '200' }, 'option'),
      ...scopes.map(scope => this.request('/v5/order/realtime', { ...scope, openOnly: '0', limit: '50' })),
    ]);
    const [account, balance, position, ticker, filters, usdt, usdc, inverse, options, ...orders] = responses.map(response => {
      if (response.status === 'rejected') throw response.reason;
      return response.value;
    });
    if (!account || !balance || !position || !ticker || !filters || !usdt || !usdc || !inverse || !options) return invalid();
    const margin = accountMode(account.result);
    const spotQty = wallet(balance.result);
    const shortQty = shortPosition(position.result);
    noOtherPositions(usdt, 'linear', true);
    const crossCheck = rows(usdt.result, 'linear').filter(row => row.symbol === SYMBOL);
    if (crossCheck.length > 1 || (crossCheck.length ? shortPosition({ category: 'linear', list: crossCheck }) : '0') !== shortQty) {
      throw new PlumbError('STALE_DATA', 'The two position reads disagree. Waiting for coherent account data.');
    }
    noOtherPositions(usdc, 'linear');
    noOtherPositions(inverse, 'inverse');
    noOtherPositions(options, 'option');
    const quote = marketPrice(ticker);
    const openOrders = orders.flatMap((wire, index) => {
      const ids = openIds(wire, scopes[index]!.category!);
      if (wire.result.nextPageCursor) ids.push(scopes[index]!.category + ':more');
      return ids;
    }).sort();
    const times = [account, balance, position, ticker, filters, usdt, usdc, inverse, options, ...orders].map(wire => wire.at);
    if (Math.max(...times) - Math.min(...times) > 3_000) {
      throw new PlumbError('STALE_DATA', 'Bybit account reads arrived too far apart.');
    }
    const observedAt = Math.max(...times);
    return {
      mode: this.mode, pairId: PAIR, observedAt, spotObservedAt: balance.at, perpObservedAt: position.at,
      priceObservedAt: ticker.at, instrumentObservedAt: filters.at, ordersObservedAt: Math.max(...orders.map(wire => wire.at)),
      spotQty, shortQty, refPrice: quote.price, askPrice: quote.ask, priceSource: 'BYBIT_INDEX', positionIdx: 0,
      accountObservedAt: Math.max(account.at, usdt.at, usdc.at, inverse.at, options.at),
      openOrders, liabilities: [], fingerprint: createHash('sha256').update(JSON.stringify([this.identity, margin, spotQty, shortQty, openOrders])).digest('hex'),
      instrument: instrument(filters.result),
    };
  }

  async readAssignedHedges(assignments: readonly HedgeAssignment[]): Promise<AuthenticatedHedgeRead[]> {
    if (!assignments.length) return [];
    const pairs = assignments.map(assignment => {
      if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
          assignment.accountId !== this.identity) {
        throw new PlumbError('SOURCE_MISMATCH', 'The hedge assignment is not bound to this Bybit Demo account.');
      }
      return { assignment, pair: definition(assignment.pairId) };
    });
    const responses = await Promise.allSettled([
      this.request('/v5/account/info', {}),
      this.request('/v5/account/wallet-balance', { accountType: 'UNIFIED' }),
      ...pairs.flatMap(({ pair }) => {
        const scope = { category: 'linear', symbol: pair.shortSymbol };
        return [
          this.paged('/v5/position/list', scope, 'linear'),
          this.request('/v5/market/tickers', scope, undefined, false),
          this.request('/v5/market/instruments-info', scope, undefined, false),
        ];
      }),
    ]);
    const wires = responses.map(response => {
      if (response.status === 'rejected') throw response.reason;
      return response.value;
    });
    const account = wires[0];
    const balance = wires[1];
    if (!account || !balance) return invalid();
    accountMode(account.result);
    const times = wires.map(wire => wire.at);
    if (Math.max(...times) - Math.min(...times) > 3_000) {
      throw new PlumbError('STALE_DATA', 'Bybit portfolio reads arrived too far apart.');
    }
    return pairs.map(({ assignment, pair }, index) => {
      const offset = 2 + index * 3;
      const position = wires[offset];
      const ticker = wires[offset + 1];
      const filters = wires[offset + 2];
      if (!position || !ticker || !filters) return invalid();
      const quote = marketPrice(ticker, pair.shortSymbol);
      return {
        observation: {
          assignmentId: assignment.id,
          environment: assignment.environment,
          spotQty: wallet(balance.result, pair.asset),
          shortQty: shortPosition(position.result, pair.shortSymbol),
          refPrice: quote.price,
          spotObservedAt: balance.at,
          shortObservedAt: position.at,
          priceObservedAt: ticker.at,
          instrumentObservedAt: filters.at,
          connection: 'FRESH',
          supported: true,
        },
        instrument: instrument(filters.result, pair),
      };
    });
  }

  async executionEvidence(assignment: HedgeAssignment, startedAt: number,
    endedAt = Date.now()): Promise<AccountExecutionEvidence[]> {
    const pair = definition(assignment.pairId);
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
        assignment.accountId !== this.identity) {
      throw new PlumbError('SOURCE_MISMATCH', 'The evidence request is not bound to this Bybit Demo account.');
    }
    if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(endedAt) || startedAt > endedAt ||
        endedAt - startedAt > 86_400_000) {
      throw new PlumbError('INVALID_REQUEST', 'Execution evidence requires a valid interval within one day.');
    }
    const scopes = [
      { category: 'spot', market: 'SPOT' as const, symbol: pair.spotSymbol },
      { category: 'linear', market: 'LINEAR_PERPETUAL' as const, symbol: pair.shortSymbol },
    ];
    const wires = await Promise.all(scopes.map(scope => this.paged('/v5/execution/list', {
      category: scope.category, symbol: scope.symbol, execType: 'Trade', limit: '100',
      startTime: String(startedAt), endTime: String(endedAt),
    }, scope.category)));
    const seen = new Set<string>();
    return wires.flatMap((wire, index) => {
      const scope = scopes[index]!;
      return rows(wire.result, scope.category).map(row => {
        sameSymbol(row, scope.symbol);
        if (row.execType !== 'Trade' || !['Buy', 'Sell'].includes(text(row.side))) return invalid();
        const executedAt = time(row.execTime);
        if (executedAt < startedAt || executedAt > endedAt + 5_000) return invalid();
        const executionId = `${scope.category}-${id(row.execId)}`;
        if (seen.has(executionId)) return invalid();
        seen.add(executionId);
        return {
          id: executionId,
          environment: assignment.environment,
          venue: assignment.venue,
          accountId: assignment.accountId,
          market: scope.market,
          symbol: scope.symbol,
          side: text(row.side) as 'Buy' | 'Sell',
          status: 'FILLED' as const,
          filledQty: positive(row.execQty),
          executedAt,
          orderId: id(row.orderId),
        };
      });
    });
  }

  async repairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; quote: ReduceShortQuote;
  }> {
    const pair = definition(assignment.pairId);
    const [reads, bookWire, ordersWire] = await Promise.all([
      this.readAssignedHedges([assignment]),
      this.request('/v5/market/orderbook', { category: 'linear', symbol: pair.shortSymbol, limit: '50' }, undefined, false),
      this.request('/v5/order/realtime', { category: 'linear', symbol: pair.shortSymbol, openOnly: '0', limit: '50' }),
    ]);
    const read = reads[0];
    if (!read) return invalid();
    if (rows(ordersWire.result, 'linear').length || ordersWire.result.nextPageCursor) {
      throw new PlumbError('CONFLICTING_ORDER', `Resolve open ${pair.shortSymbol} orders before repair.`);
    }
    const now = Date.now();
    const risk = measureAssignedHedge(assignment, read.observation, [], now);
    if (risk.state !== 'SHORT_EXCESS' || !risk.targetMismatchQty || !risk.netQuantity) {
      throw new PlumbError('NO_REPAIR', 'This assignment does not have executable excess short exposure.');
    }
    const step = new D(positive(read.instrument.step));
    const qty = new D(positive(risk.targetMismatchQty)).div(step).floor().times(step);
    if (qty.isZero()) throw new PlumbError('BELOW_MINIMUM', 'The mismatch is below the current quantity step.');
    return {
      read,
      quote: quoteReduceShort({
        symbol: pair.shortSymbol, qty: qty.toFixed(step.decimalPlaces()), beforeNetQty: risk.netQuantity,
        referencePrice: read.observation.refPrice, feeBps, instrument: read.instrument,
        book: orderBook(bookWire.result, pair, bookWire.at), bounds, now,
      }),
    };
  }

  async submitAssignedReduceShort(assignment: HedgeAssignment, qty: string, linkId: string,
    maxSlippageBps: string, priceBound: string): Promise<string> {
    const pair = definition(assignment.pairId);
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
        assignment.accountId !== this.identity) {
      throw new PlumbError('SOURCE_MISMATCH', 'The repair assignment is not bound to this Bybit Demo account.');
    }
    positive(qty);
    if (!/^plumb2-[a-f0-9]{29}$/.test(linkId)) return invalid();
    const tolerance = new D(decimal(maxSlippageBps)).div(100);
    if (tolerance.lte(0) || tolerance.gt(10)) {
      throw new PlumbError('INVALID_BOUND', 'Bybit market slippage must be above zero and at most 10%.');
    }
    const { result } = await this.request('/v5/order/create', {}, {
      category: 'linear', symbol: pair.shortSymbol, side: 'Buy', orderType: 'Limit', qty,
      price: positive(priceBound), timeInForce: 'IOC', positionIdx: 0, reduceOnly: true, orderLinkId: linkId,
    });
    if (result.orderLinkId !== linkId) return invalid();
    return id(result.orderId);
  }

  async spotRepairQuote(assignment: HedgeAssignment, bounds: ExecutionBounds, feeBps: string): Promise<{
    read: AuthenticatedHedgeRead; instrument: Instrument; quote: ReduceSpotQuote;
  }> {
    const pair = definition(assignment.pairId);
    const [reads, filters, ticker, bookWire, ordersWire] = await Promise.all([
      this.readAssignedHedges([assignment]),
      this.request('/v5/market/instruments-info', { category: 'spot', symbol: pair.spotSymbol }, undefined, false),
      this.request('/v5/market/tickers', { category: 'spot', symbol: pair.spotSymbol }, undefined, false),
      this.request('/v5/market/orderbook', { category: 'spot', symbol: pair.spotSymbol, limit: '50' }, undefined, false),
      this.request('/v5/order/realtime', { category: 'spot', symbol: pair.spotSymbol, openOnly: '0', limit: '50' }),
    ]);
    const read = reads[0];
    if (!read) return invalid();
    if (rows(ordersWire.result, 'spot').length || ordersWire.result.nextPageCursor) {
      throw new PlumbError('CONFLICTING_ORDER', `Resolve open ${pair.spotSymbol} spot orders before inventory reduction.`);
    }
    const tickerRows = rows(ticker.result, 'spot');
    if (tickerRows.length !== 1) return invalid();
    const tickerRow = tickerRows[0]!;
    sameSymbol(tickerRow, pair.spotSymbol);
    const currentInstrument = spotInstrument(filters.result, pair);
    return {
      read,
      instrument: currentInstrument,
      quote: quoteReduceSpot({
        symbol: pair.spotSymbol, spotQty: read.observation.spotQty, shortQty: read.observation.shortQty,
        targetRatio: assignment.targetRatio, reservedSpotQty: assignment.reservedSpotQty,
        referencePrice: positive(tickerRow.lastPrice), feeBps, instrument: currentInstrument,
        book: orderBook(bookWire.result, pair, bookWire.at), bounds, now: Date.now(),
      }),
    };
  }

  async submitAssignedSpotReduction(assignment: HedgeAssignment, qty: string, linkId: string,
    maxSlippageBps: string, priceFloor: string): Promise<string> {
    const pair = definition(assignment.pairId);
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
        assignment.accountId !== this.identity || !/^plumb2-[a-f0-9]{29}$/.test(linkId)) {
      throw new PlumbError('SOURCE_MISMATCH', 'The spot reduction is not bound to this Bybit Demo assignment.');
    }
    const tolerance = new D(decimal(maxSlippageBps)).div(100);
    if (tolerance.lte(0) || tolerance.gt(10)) throw new PlumbError('INVALID_BOUND', 'Spot slippage bound is invalid.');
    const { result } = await this.request('/v5/order/create', {}, {
      category: 'spot', symbol: pair.spotSymbol, side: 'Sell', orderType: 'Limit', qty: positive(qty),
      price: positive(priceFloor), timeInForce: 'IOC', marketUnit: 'baseCoin', isLeverage: 0,
      orderFilter: 'Order', orderLinkId: linkId,
    });
    if (result.orderLinkId !== linkId) return invalid();
    return id(result.orderId);
  }

  async assignedOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    startedAt: number): Promise<OrderEvidence> {
    const pair = definition(assignment.pairId);
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
        assignment.accountId !== this.identity || !/^plumb2-[a-f0-9]{29}$/.test(linkId)) {
      throw new PlumbError('SOURCE_MISMATCH', 'The order evidence is not bound to this repair assignment.');
    }
    const params = { category: 'linear', symbol: pair.shortSymbol, orderLinkId: linkId };
    const orders = await this.request('/v5/order/realtime', params);
    let list = rows(orders.result, 'linear');
    if (!list.length) list = rows((await this.request('/v5/order/history', params)).result, 'linear');
    if (list.length > 1) return invalid();
    const order = list[0];
    if (order && (order.symbol !== pair.shortSymbol || order.orderLinkId !== linkId || order.side !== 'Buy' ||
        order.orderType !== 'Limit' || order.timeInForce !== 'IOC' || order.positionIdx !== 0 || order.reduceOnly !== true)) return invalid();
    const identity = order ? id(order.orderId) : orderId;
    if (orderId && identity !== orderId) return invalid();
    const trades = await this.paged('/v5/execution/list', {
      ...params, ...(identity ? { orderId: identity } : {}), execType: 'Trade', limit: '100',
      startTime: String(Math.max(startedAt - 5_000, Date.now() - 6 * 86_400_000)),
    }, 'linear');
    let inferredId = identity;
    const fills = rows(trades.result, 'linear').map((row): Fill => {
      const actualId = id(row.orderId);
      if (row.symbol !== pair.shortSymbol || row.orderLinkId !== linkId || row.side !== 'Buy' ||
          row.orderType !== 'Limit' || row.execType !== 'Trade' || (inferredId && actualId !== inferredId)) return invalid();
      inferredId = actualId;
      return { id: id(row.execId), qty: positive(row.execQty), price: positive(row.execPrice), at: time(row.execTime) };
    });
    if (!order) return { orderId: inferredId, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', terminalAt: null, fills };
    const exchangeStatus = text(order.orderStatus);
    const state = Object.hasOwn(TERMINALS, exchangeStatus) ? TERMINALS[exchangeStatus]!
      : ['New', 'PartiallyFilled', 'Created', 'Untriggered', 'Triggered'].includes(exchangeStatus) ? 'OPEN' : 'UNKNOWN';
    return { orderId: identity, state, exchangeStatus, fills, cumulativeQty: decimal(order.cumExecQty),
      terminalAt: state === 'OPEN' || state === 'UNKNOWN' ? null : time(order.updatedTime) };
  }

  async assignedSpotOrderEvidence(assignment: HedgeAssignment, linkId: string, orderId: string | null,
    startedAt: number): Promise<OrderEvidence> {
    const pair = definition(assignment.pairId);
    if (assignment.environment !== 'AUTHENTICATED_DEMO' || assignment.venue !== 'bybit-demo' ||
        assignment.accountId !== this.identity || !/^plumb2-[a-f0-9]{29}$/.test(linkId)) {
      throw new PlumbError('SOURCE_MISMATCH', 'The spot evidence is not bound to this assignment.');
    }
    const params = { category: 'spot', symbol: pair.spotSymbol, orderLinkId: linkId };
    let list = rows((await this.request('/v5/order/realtime', params)).result, 'spot');
    if (!list.length) list = rows((await this.request('/v5/order/history', params)).result, 'spot');
    if (list.length > 1) return invalid();
    const order = list[0];
    if (order && (order.symbol !== pair.spotSymbol || order.orderLinkId !== linkId || order.side !== 'Sell' ||
        order.orderType !== 'Limit' || order.timeInForce !== 'IOC')) return invalid();
    const identity = order ? id(order.orderId) : orderId;
    if (orderId && identity !== orderId) return invalid();
    const trades = await this.paged('/v5/execution/list', {
      ...params, ...(identity ? { orderId: identity } : {}), execType: 'Trade', limit: '100',
      startTime: String(Math.max(startedAt - 5_000, Date.now() - 6 * 86_400_000)),
    }, 'spot');
    let inferredId = identity;
    const fills = rows(trades.result, 'spot').map((row): Fill => {
      const actualId = id(row.orderId);
      if (row.symbol !== pair.spotSymbol || row.orderLinkId !== linkId || row.side !== 'Sell' ||
          row.orderType !== 'Market' || row.execType !== 'Trade' || (inferredId && actualId !== inferredId)) return invalid();
      inferredId = actualId;
      return { id: id(row.execId), qty: positive(row.execQty), price: positive(row.execPrice), at: time(row.execTime) };
    });
    if (!order) return { orderId: inferredId, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', terminalAt: null, fills };
    const exchangeStatus = text(order.orderStatus);
    const state = Object.hasOwn(TERMINALS, exchangeStatus) ? TERMINALS[exchangeStatus]!
      : ['New', 'PartiallyFilled', 'Created'].includes(exchangeStatus) ? 'OPEN' : 'UNKNOWN';
    return { orderId: identity, state, exchangeStatus, fills, cumulativeQty: decimal(order.cumExecQty),
      terminalAt: state === 'OPEN' || state === 'UNKNOWN' ? null : time(order.updatedTime) };
  }

  async submit(qty: string, linkId: string): Promise<string> {
    positive(qty);
    if (!/^plumb-[a-f0-9]{30}$/.test(linkId)) return invalid();
    const { result } = await this.request('/v5/order/create', {}, {
      category: 'linear', symbol: SYMBOL, side: 'Buy', orderType: 'Market', qty, positionIdx: 0, reduceOnly: true,
      orderLinkId: linkId, slippageToleranceType: 'Percent', slippageTolerance: '0.5',
    });
    if (result.orderLinkId !== linkId) return invalid();
    return id(result.orderId);
  }

  async btcSpotSalesSince(startedAt: number): Promise<(Fill & { orderId: string })[]> {
    const endTime = Date.now();
    if (!Number.isSafeInteger(startedAt) || startedAt > endTime || endTime - startedAt > 86_400_000) {
      throw new PlumbError('INVALID_REQUEST', 'Spot sale evidence requires a time within the past day.');
    }
    const { result } = await this.paged('/v5/execution/list', {
      category: 'spot', symbol: SYMBOL, execType: 'Trade', limit: '100',
      startTime: String(startedAt), endTime: String(endTime),
    }, 'spot');
    return rows(result, 'spot').filter(row => row.side === 'Sell').map(row => {
      sameSymbol(row);
      if (row.execType !== 'Trade') return invalid();
      const at = time(row.execTime);
      if (at < startedAt || at > endTime + 5_000) return invalid();
      const fill: Fill & { orderId: string } = {
        id: id(row.execId), orderId: id(row.orderId), qty: positive(row.execQty), price: positive(row.execPrice), at,
      };
      if (row.execFee !== undefined && row.execFee !== '') fill.fee = decimal(row.execFee, true);
      if (row.feeCurrency !== undefined && row.feeCurrency !== '') fill.feeCurrency = id(row.feeCurrency);
      return fill;
    });
  }

  async evidence(linkId: string, orderId: string | null, startedAt: number): Promise<OrderEvidence> {
    const params = { category: 'linear', symbol: SYMBOL, orderLinkId: linkId };
    const orders = await this.request('/v5/order/realtime', params);
    let list = rows(orders.result, 'linear');
    if (!list.length) {
      const history = await this.request('/v5/order/history', params);
      list = rows(history.result, 'linear');
    }
    if (list.length > 1) return invalid();
    const order = list[0];
    if (order && (order.symbol !== SYMBOL || order.orderLinkId !== linkId || order.side !== 'Buy' ||
        order.orderType !== 'Market' || order.positionIdx !== 0 || order.reduceOnly !== true)) return invalid();
    const identity = order ? id(order.orderId) : orderId;
    if (orderId && identity !== orderId) return invalid();
    const trades = await this.paged('/v5/execution/list', {
      ...params, ...(identity ? { orderId: identity } : {}), execType: 'Trade', limit: '100',
      startTime: String(Math.max(startedAt - 5_000, Date.now() - 6 * 86_400_000)),
    }, 'linear');
    let inferredId = identity;
    const fills = rows(trades.result, 'linear').map((row): Fill => {
      const actualId = id(row.orderId);
      if (row.symbol !== SYMBOL || row.orderLinkId !== linkId || row.side !== 'Buy' ||
          row.orderType !== 'Market' || row.execType !== 'Trade' || (inferredId && actualId !== inferredId)) return invalid();
      inferredId = actualId;
      const fill: Fill = { id: id(row.execId), qty: positive(row.execQty), price: positive(row.execPrice), at: time(row.execTime) };
      if (row.execFee !== undefined && row.execFee !== '') fill.fee = decimal(row.execFee, true);
      if (row.feeCurrency !== undefined && row.feeCurrency !== '') fill.feeCurrency = id(row.feeCurrency);
      return fill;
    });
    if (!order) return { orderId: inferredId, state: 'UNKNOWN', exchangeStatus: null, cumulativeQty: '0', terminalAt: null, fills };
    const exchangeStatus = text(order.orderStatus);
    const state = Object.hasOwn(TERMINALS, exchangeStatus) ? TERMINALS[exchangeStatus]!
      : ['New', 'PartiallyFilled', 'Created', 'Untriggered', 'Triggered'].includes(exchangeStatus) ? 'OPEN' : 'UNKNOWN';
    return {
      orderId: identity, state, exchangeStatus, fills,
      cumulativeQty: decimal(order.cumExecQty),
      terminalAt: state === 'OPEN' || state === 'UNKNOWN' ? null : time(order.updatedTime),
    };
  }
}
