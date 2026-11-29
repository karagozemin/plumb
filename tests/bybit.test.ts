import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { BybitDemo, DEMO_HOST, instrument, shortPosition, wallet } from '../server/bybit.ts';
import { isFresh } from '../shared/hedge.ts';

const coin = {
  coin: 'BTC', spotBorrow: '0', borrowAmount: '0', accruedInterest: '0',
  walletBalance: '0.060000', locked: '0', spotHedgingQty: '0',
  marginCollateral: true, collateralSwitch: false,
};
const unified = (coins: unknown[]) => ({ list: [{ accountType: 'UNIFIED', coin: coins }] });
const position = { symbol: 'BTCUSDT', side: 'Sell', size: '0.10', positionIdx: 0, positionStatus: 'Normal' };
const derivative = <T>(list: T[], category = 'linear') => ({ category, list, nextPageCursor: '' });
const filters = derivative([{
  symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', settleCoin: 'USDT', status: 'Trading',
  contractType: 'LinearPerpetual', lotSizeFilter: { qtyStep: '0.001', minOrderQty: '0.001', maxMktOrderQty: '150', minNotionalValue: '5' },
}]);

test('T05 wallet normalization uses the BTC wallet field and rejects borrowing and collateral', () => {
  assert.equal(wallet(unified([{ ...coin, equity: '-50', availableToWithdraw: '0' }])), '0.06');
  assert.equal(wallet(unified([])), '0');
  assert.throws(() => wallet({ list: [] }), { code: 'MALFORMED_DATA' });
  assert.throws(() => wallet(unified([{ ...coin, spotBorrow: '0.001' }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => wallet(unified([coin, { ...coin, coin: 'USDT', borrowAmount: '1' }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => wallet(unified([{ ...coin, locked: '0.002' }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => wallet(unified([{ ...coin, collateralSwitch: true }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => wallet(unified([{ ...coin, walletBalance: undefined }])), { code: 'MALFORMED_DATA' });
});

test('T05 only validated one-way short or documented empty derivatives normalize', () => {
  assert.equal(shortPosition(derivative([position])), '0.1');
  assert.equal(shortPosition(derivative([{ ...position, size: '0', side: '' }])), '0');
  assert.equal(shortPosition(derivative([])), '0');
  assert.throws(() => shortPosition(derivative([{ ...position, side: 'Buy' }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => shortPosition(derivative([{ ...position, positionIdx: 2 }])), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => shortPosition(derivative([{ ...position, size: undefined }])), { code: 'MALFORMED_DATA' });
  assert.throws(() => shortPosition(derivative([], 'inverse')), { code: 'MALFORMED_DATA' });
});

test('T06 instrument validation requires the supported BTCUSDT perpetual and exact filters', () => {
  assert.deepEqual(instrument(filters), { step: '0.001', minQty: '0.001', maxMarketQty: '150', minNotional: '5', trading: true });
  assert.throws(() => instrument(derivative([{ ...filters.list[0], contractType: 'InversePerpetual' }])),
    { code: 'UNSUPPORTED_ACCOUNT' });
});

test('Bybit fixture proves pinned Demo origin, exact signed parameters, order identity and evidence fallback', async () => {
  const signedKey = 'fixture-key';
  const signedSecret = 'fixture-secret';
  const clientId = 'plumb-' + '1'.repeat(30);
  const seen: string[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    seen.push(url.pathname);
    assert.equal(url.origin, DEMO_HOST);
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    if (url.pathname.includes('/market/')) {
      assert.equal(headers.has('X-BAPI-API-KEY'), false);
    } else {
      const payload = init?.method === 'POST' ? String(init.body) : url.search.slice(1);
      const signed = createHmac('sha256', signedSecret)
        .update(headers.get('X-BAPI-TIMESTAMP') + signedKey + headers.get('X-BAPI-RECV-WINDOW') + payload).digest('hex');
      assert.equal(headers.get('X-BAPI-API-KEY'), signedKey);
      assert.equal(headers.get('X-BAPI-SIGN'), signed);
    }
    const category = url.searchParams.get('category') ?? 'linear';
    const filled = {
      orderId: 'fixture-order', orderLinkId: clientId, symbol: 'BTCUSDT', side: 'Buy', orderType: 'Market',
      positionIdx: 0, reduceOnly: true, orderStatus: 'Filled', cumExecQty: '0.040', updatedTime: String(Date.now()),
    };
    let response: object;
    switch (url.pathname) {
      case '/v5/account/info':
        response = { unifiedMarginStatus: 6, spotHedgingStatus: 'OFF', isMasterTrader: false, marginMode: 'REGULAR_MARGIN' };
        break;
      case '/v5/account/wallet-balance':
        response = unified([coin]);
        break;
      case '/v5/position/list':
        response = derivative(url.searchParams.get('symbol') || url.searchParams.get('settleCoin') === 'USDT' ? [position] : [], category);
        break;
      case '/v5/market/tickers':
        response = derivative([{ symbol: 'BTCUSDT', indexPrice: '100000', ask1Price: '100000.10' }]);
        break;
      case '/v5/market/instruments-info':
        response = filters;
        break;
      case '/v5/order/realtime':
        response = derivative([], category);
        break;
      case '/v5/order/history':
        assert.equal(url.searchParams.get('orderLinkId'), clientId);
        response = derivative([filled]);
        break;
      case '/v5/execution/list':
        assert.equal(url.searchParams.get('orderId'), 'fixture-order');
        response = derivative([{
          ...filled, execType: 'Trade', execId: 'fixture-fill', execQty: '0.04', execPrice: '100000',
          execTime: String(Date.now()), execFee: '0.01', feeCurrency: 'USDT',
        }]);
        break;
      case '/v5/order/create':
        assert.deepEqual(JSON.parse(String(init?.body)), {
          category: 'linear', symbol: 'BTCUSDT', side: 'Buy', orderType: 'Market', qty: '0.040',
          positionIdx: 0, reduceOnly: true, orderLinkId: clientId, slippageToleranceType: 'Percent', slippageTolerance: '0.5',
        });
        response = { orderId: 'fixture-order', orderLinkId: clientId };
        break;
      default: throw new Error('Unhandled fixture route');
    }
    return Response.json({ retCode: 0, result: response, time: Date.now() });
  };
  const venue = new BybitDemo(signedKey, signedSecret, transport);
  const snapshot = await venue.read();
  assert.equal(snapshot.spotQty, '0.06');
  assert.equal(snapshot.shortQty, '0.1');
  assert.equal(isFresh(snapshot, Date.now()), true);
  const orderId = await venue.submit('0.040', clientId);
  assert.equal(orderId, 'fixture-order');
  const evidence = await venue.evidence(clientId, orderId, Date.now());
  assert.equal(evidence.state, 'FILLED');
  assert.equal(evidence.fills[0]?.id, 'fixture-fill');
  assert.equal(seen.filter(path => path === '/v5/order/create').length, 1);
});

test('Bybit transport rejects malformed envelopes, expired data, ambiguous outcomes and rate-limit bursts', async () => {
  for (const [envelope, code] of [
    [{ retCode: '0', result: {} }, 'MALFORMED_DATA'],
    [{ retCode: 0, result: {}, time: Date.now() - 30_000 }, 'STALE_DATA'],
    [{ retCode: 10000, result: {} }, 'VENUE_ERROR'],
    [{ retCode: 110017, result: {} }, 'EXCHANGE_REJECTED'],
  ]) {
    const venue = new BybitDemo('test', 'test', async () => Response.json(envelope));
    await assert.rejects(venue.submit('0.040', 'plumb-' + 'a'.repeat(30)), { code });
  }
  let requests = 0;
  const limited = new BybitDemo('test', 'test', async () => {
    requests++;
    return new Response(null, { status: 429 });
  });
  const link = 'plumb-' + 'a'.repeat(30);
  await assert.rejects(limited.submit('0.040', link), { code: 'RATE_LIMIT' });
  await assert.rejects(limited.submit('0.040', link), { code: 'RATE_LIMIT' });
  assert.equal(requests, 1);
});
