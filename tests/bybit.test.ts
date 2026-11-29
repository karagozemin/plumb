import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { BybitDemo, DEMO_HOST, instrument, orderBook, shortPosition, spotInstrument, wallet } from '../server/bybit.ts';
import { isFresh } from '../shared/hedge.ts';
import { HEDGE_DEFINITIONS } from '../shared/registry.ts';
import type { HedgeAssignment } from '../shared/registry.ts';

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
  contractType: 'LinearPerpetual', lotSizeFilter: { qtyStep: '0.001', minOrderQty: '0.001', maxOrderQty: '150', minNotionalValue: '5' },
  priceFilter: { tickSize: '0.1' },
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
  assert.deepEqual(instrument(filters), { step: '0.001', priceStep: '0.1', minQty: '0.001', maxMarketQty: '150', minNotional: '5', trading: true });
  assert.throws(() => instrument(derivative([{ ...filters.list[0], contractType: 'InversePerpetual' }])),
    { code: 'UNSUPPORTED_ACCOUNT' });
});

test('v2 normalization validates ETH and SOL against explicit pair definitions', () => {
  const eth = HEDGE_DEFINITIONS['eth-spot-ethusdt-short'];
  const sol = HEDGE_DEFINITIONS['sol-spot-solusdt-short'];
  assert.equal(wallet(unified([{ ...coin, coin: 'ETH', walletBalance: '2.5' }]), 'ETH'), '2.5');
  assert.equal(shortPosition(derivative([{ ...position, symbol: 'ETHUSDT', size: '2' }]), eth.shortSymbol), '2');
  const solFilters = derivative([{
    ...filters.list[0], symbol: sol.shortSymbol, baseCoin: sol.asset,
    lotSizeFilter: { qtyStep: '0.1', minOrderQty: '0.1', maxOrderQty: '1000', minNotionalValue: '5' },
  }]);
  assert.deepEqual(instrument(solFilters, sol), {
    step: '0.1', priceStep: '0.1', minQty: '0.1', maxMarketQty: '1000', minNotional: '5', trading: true,
  });
  assert.throws(() => instrument(solFilters, eth), { code: 'MALFORMED_DATA' });
});

test('v2 Bybit order book parser binds symbol, depth and exchange timestamp', () => {
  const receivedAt = Date.now();
  assert.deepEqual(orderBook({
    s: 'BTCUSDT', ts: receivedAt - 100,
    b: [['59990', '1'], ['59980', '2']], a: [['60010', '0.5'], ['60020', '1']],
  }, HEDGE_DEFINITIONS['btc-spot-btcusdt-short'], receivedAt), {
    symbol: 'BTCUSDT', observedAt: receivedAt - 100,
    bids: [{ price: '59990', qty: '1' }, { price: '59980', qty: '2' }],
    asks: [{ price: '60010', qty: '0.5' }, { price: '60020', qty: '1' }],
  });
  assert.throws(() => orderBook({ s: 'ETHUSDT', ts: receivedAt, b: [], a: [] },
    HEDGE_DEFINITIONS['btc-spot-btcusdt-short'], receivedAt), { code: 'MALFORMED_DATA' });
  assert.throws(() => orderBook({ s: 'BTCUSDT', ts: receivedAt - 2_001, b: [], a: [] },
    HEDGE_DEFINITIONS['btc-spot-btcusdt-short'], receivedAt), { code: 'STALE_BOOK' });
});

test('v2 spot instrument uses current base precision, amount minimum and market maximum', () => {
  const pair = HEDGE_DEFINITIONS['btc-spot-btcusdt-short'];
  assert.deepEqual(spotInstrument({ category: 'spot', list: [{
    symbol: 'BTCUSDT', baseCoin: 'BTC', quoteCoin: 'USDT', status: 'Trading',
    lotSizeFilter: { basePrecision: '0.000001', minOrderAmt: '5', maxOrderQty: '10' },
    priceFilter: { tickSize: '0.1' },
  }] }, pair), { step: '0.000001', priceStep: '0.1', minQty: '0.000001', maxMarketQty: '10', minNotional: '5', trading: true });
});

test('v2 Bybit reader returns coherent authenticated observations and constraints for registered pairs', async () => {
  const assets = {
    BTC: { spot: '0.006', short: '0.006', price: '60000', step: '0.001' },
    ETH: { spot: '2.5', short: '2', price: '3000', step: '0.01' },
  } as const;
  const venue = new BybitDemo('portfolio-key', 'portfolio-secret', async input => {
    const url = new URL(String(input));
    let result: object;
    if (url.pathname === '/v5/account/info') {
      result = { unifiedMarginStatus: 6, spotHedgingStatus: 'OFF', isMasterTrader: false, marginMode: 'REGULAR_MARGIN' };
    } else if (url.pathname === '/v5/account/wallet-balance') {
      result = unified(Object.entries(assets).map(([asset, values]) => ({ ...coin, coin: asset, walletBalance: values.spot })));
    } else {
      const symbol = url.searchParams.get('symbol');
      const asset = symbol?.replace('USDT', '') as keyof typeof assets;
      const values = assets[asset];
      assert.ok(values);
      if (url.pathname === '/v5/position/list') {
        result = derivative([{ ...position, symbol, size: values.short }]);
      } else if (url.pathname === '/v5/market/tickers') {
        result = derivative([{ symbol, indexPrice: values.price, ask1Price: values.price }]);
      } else if (url.pathname === '/v5/market/instruments-info') {
        result = derivative([{
          ...filters.list[0], symbol, baseCoin: asset,
          lotSizeFilter: { qtyStep: values.step, minOrderQty: values.step, maxOrderQty: '1000', minNotionalValue: '5' },
        }]);
      } else throw new Error('Unhandled portfolio fixture route');
    }
    return Response.json({ retCode: 0, result, time: Date.now() });
  });
  const assignment = (id: string, pairId: HedgeAssignment['pairId']): HedgeAssignment => ({
    id, pairId, environment: 'AUTHENTICATED_DEMO', venue: 'bybit-demo', accountId: venue.identity,
    targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0',
  });
  const reads = await venue.readAssignedHedges([
    assignment('btc-primary', 'btc-spot-btcusdt-short'),
    assignment('eth-primary', 'eth-spot-ethusdt-short'),
  ]);
  assert.deepEqual(reads.map(read => [read.observation.assignmentId, read.observation.spotQty,
    read.observation.shortQty, read.instrument.step]), [
    ['btc-primary', '0.006', '0.006', '0.001'],
    ['eth-primary', '2.5', '2', '0.01'],
  ]);
  await assert.rejects(venue.readAssignedHedges([{
    ...assignment('wrong-account', 'btc-spot-btcusdt-short'), accountId: 'other-account',
  }]), { code: 'SOURCE_MISMATCH' });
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
      case '/v5/position/list': {
        const symbol = url.searchParams.get('symbol');
        const hedge = symbol || url.searchParams.get('settleCoin') === 'USDT';
        const cursor = url.searchParams.get('cursor');
        if (cursor) {
          assert.equal(cursor, 'position:1');
          assert.match(url.search, /cursor=position%3A1$/);
          response = derivative(symbol ? [{
            ...position, size: '0', side: '', positionStatus: '', updatedTime: '', seq: -1,
          }] : [], category);
        } else {
          response = { ...derivative(hedge ? [position] : [], category), nextPageCursor: hedge ? 'position%3A1' : '' };
        }
        break;
      }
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
      case '/v5/execution/list': {
        assert.equal(url.searchParams.get('orderId'), 'fixture-order');
        const cursor = url.searchParams.get('cursor');
        if (cursor) assert.equal(cursor, 'fills:2');
        const fill = {
          ...filled, execType: 'Trade', execId: cursor ? 'second-fill' : 'fixture-fill',
          execQty: cursor ? '0.015' : '0.025', execPrice: '100000',
          execTime: String(Date.now()), execFee: '0.01', feeCurrency: 'USDT',
        };
        response = { ...derivative([fill]), nextPageCursor: cursor ? '' : 'fills%3A2' };
        break;
      }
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
  assert.deepEqual(evidence.fills.map(fill => [fill.id, fill.qty]), [['fixture-fill', '0.025'], ['second-fill', '0.015']]);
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

test('Demo spot incident evidence reads signed BTCUSDT sells and excludes buys', async () => {
  const now = Date.now();
  const base = {
    symbol: 'BTCUSDT', execType: 'Trade', execQty: '0.004', execPrice: '60000',
    execTime: String(now - 500), execFee: '0.24', feeCurrency: 'USDT',
  };
  const venue = new BybitDemo('fixture-key', 'fixture-secret', async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, DEMO_HOST);
    assert.equal(url.pathname, '/v5/execution/list');
    assert.equal(url.searchParams.get('category'), 'spot');
    assert.equal(url.searchParams.get('symbol'), 'BTCUSDT');
    assert.equal(init?.method, 'GET');
    assert.equal(new Headers(init?.headers).get('X-BAPI-API-KEY'), 'fixture-key');
    const cursor = url.searchParams.get('cursor');
    if (cursor) {
      assert.equal(cursor, 'spot:cursor');
      return Response.json({ retCode: 0, result: derivative([], 'spot') });
    }
    return Response.json({ retCode: 0, result: { ...derivative([
      { ...base, side: 'Buy', orderId: 'buy-order', execId: 'buy-fill' },
      { ...base, side: 'Sell', orderId: 'sell-order', execId: 'sell-fill' },
    ], 'spot'), nextPageCursor: 'spot%3Acursor' } });
  });
  assert.deepEqual(await venue.btcSpotSalesSince(now - 1_000), [{
    id: 'sell-fill', orderId: 'sell-order', qty: '0.004', price: '60000', at: now - 500,
    fee: '0.24', feeCurrency: 'USDT',
  }]);
});

test('v2 evidence reader normalizes authenticated spot and derivative fills for one assignment', async () => {
  const at = Date.now() - 250;
  const venue = new BybitDemo('evidence-key', 'evidence-secret', async input => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/v5/execution/list');
    const category = url.searchParams.get('category')!;
    const side = category === 'spot' ? 'Sell' : 'Buy';
    const result = derivative([{
      symbol: 'BTCUSDT', execType: 'Trade', side, execId: category + '-fill', orderId: category + '-order',
      execQty: category === 'spot' ? '0.0015' : '0.002', execTime: String(at),
    }], category);
    return Response.json({ retCode: 0, result, time: Date.now() });
  });
  const assignment: HedgeAssignment = {
    id: 'btc-primary', pairId: 'btc-spot-btcusdt-short', environment: 'AUTHENTICATED_DEMO',
    venue: 'bybit-demo', accountId: venue.identity, targetRatio: '1', toleranceQty: '0',
    driftThresholdQty: '0.001', reservedSpotQty: '0',
  };
  const rows = await venue.executionEvidence(assignment, at - 1_000, at + 1_000);
  assert.deepEqual(rows.map(row => [row.id, row.market, row.side, row.filledQty]), [
    ['spot-spot-fill', 'SPOT', 'Sell', '0.0015'],
    ['linear-linear-fill', 'LINEAR_PERPETUAL', 'Buy', '0.002'],
  ]);
});

test('v2 pair-generic submission preserves reduce-only bounded terms and reconciles fills', async () => {
  const linkId = 'plumb2-' + 'a'.repeat(29);
  const now = Date.now();
  let creates = 0;
  const venue = new BybitDemo('generic-key', 'generic-secret', async (input, init) => {
    const url = new URL(String(input));
    let result: object;
    if (url.pathname === '/v5/order/create') {
      creates++;
      assert.deepEqual(JSON.parse(String(init?.body)), {
        category: 'linear', symbol: 'ETHUSDT', side: 'Buy', orderType: 'Limit', qty: '0.25',
        price: '3010', timeInForce: 'IOC', positionIdx: 0, reduceOnly: true, orderLinkId: linkId,
      });
      result = { orderId: 'eth-order', orderLinkId: linkId };
    } else if (url.pathname === '/v5/order/realtime') {
      result = derivative([{
      orderId: 'eth-order', orderLinkId: linkId, symbol: 'ETHUSDT', side: 'Buy', orderType: 'Limit',
        timeInForce: 'IOC', positionIdx: 0, reduceOnly: true, orderStatus: 'Filled', cumExecQty: '0.25', updatedTime: String(now),
      }]);
    } else if (url.pathname === '/v5/execution/list') {
      result = derivative([{
        orderId: 'eth-order', orderLinkId: linkId, symbol: 'ETHUSDT', side: 'Buy', orderType: 'Limit',
        execType: 'Trade', execId: 'eth-fill', execQty: '0.25', execPrice: '3000', execTime: String(now),
      }]);
    } else throw new Error('Unhandled generic execution fixture');
    return Response.json({ retCode: 0, result, time: Date.now() });
  });
  const assignment: HedgeAssignment = {
    id: 'eth-primary', pairId: 'eth-spot-ethusdt-short', environment: 'AUTHENTICATED_DEMO',
    venue: 'bybit-demo', accountId: venue.identity, targetRatio: '1', toleranceQty: '0',
    driftThresholdQty: '0.01', reservedSpotQty: '0',
  };
  const orderId = await venue.submitAssignedReduceShort(assignment, '0.25', linkId, '10', '3010');
  assert.equal(orderId, 'eth-order');
  const evidence = await venue.assignedOrderEvidence(assignment, linkId, orderId, now - 1_000);
  assert.equal(evidence.state, 'FILLED');
  assert.equal(evidence.fills[0]?.qty, '0.25');
  assert.equal(creates, 1);
});

test('v2 spot reduction explicitly disables borrowing and sells base inventory with bounded slippage', async () => {
  const linkId = 'plumb2-' + 'b'.repeat(29);
  const venue = new BybitDemo('spot-key', 'spot-secret', async (_input, init) => {
    assert.deepEqual(JSON.parse(String(init?.body)), {
      category: 'spot', symbol: 'SOLUSDT', side: 'Sell', orderType: 'Limit', qty: '1.5',
      price: '99', timeInForce: 'IOC', marketUnit: 'baseCoin', isLeverage: 0,
      orderFilter: 'Order', orderLinkId: linkId,
    });
    return Response.json({ retCode: 0, result: { orderId: 'spot-order', orderLinkId: linkId }, time: Date.now() });
  });
  const assignment: HedgeAssignment = {
    id: 'sol-primary', pairId: 'sol-spot-solusdt-short', environment: 'AUTHENTICATED_DEMO',
    venue: 'bybit-demo', accountId: venue.identity, targetRatio: '1', toleranceQty: '0',
    driftThresholdQty: '0.1', reservedSpotQty: '2',
  };
  assert.equal(await venue.submitAssignedSpotReduction(assignment, '1.5', linkId, '20', '99'), 'spot-order');
});

test('Bybit fails closed when a pagination cursor repeats', async () => {
  let requests = 0;
  const venue = new BybitDemo('fixture-key', 'fixture-secret', async () => {
    requests++;
    return Response.json({ retCode: 0, result: { ...derivative([], 'spot'), nextPageCursor: 'stuck%3A1' } });
  });
  await assert.rejects(venue.btcSpotSalesSince(Date.now() - 1_000), { code: 'INCOMPLETE_DATA' });
  assert.equal(requests, 2);
});
