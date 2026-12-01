import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { OKX_DEMO_HOST, OkxDemo, okxBook, okxContractInstrument, okxContractOrderSize,
  okxShortPosition, okxWallet } from '../server/okx.ts';
import { HEDGE_DEFINITIONS } from '../shared/registry.ts';
import type { HedgeAssignment } from '../shared/registry.ts';
import { deriveRiskEvent } from '../shared/events.ts';

const pair = HEDGE_DEFINITIONS['btc-spot-btcusdt-short'];
const contract = {
  instId: 'BTC-USDT-SWAP', instType: 'SWAP', ctType: 'linear', state: 'live', settleCcy: 'USDT',
  ctValCcy: 'BTC', ctVal: '0.01', ctMult: '1', lotSz: '1', minSz: '1', maxLmtSz: '10000',
  tickSz: '0.1',
};
const spot = {
  instId: 'BTC-USDT', instType: 'SPOT', state: 'live', baseCcy: 'BTC', quoteCcy: 'USDT',
  lotSz: '0.00000001', minSz: '0.00001', maxLmtSz: '100',
  tickSz: '0.1',
};
const balance = {
  details: [{ ccy: 'BTC', cashBal: '0.06', liab: '0', crossLiab: '0', isoLiab: '0', uplLiab: '0',
    borrowFroz: '0', frozenBal: '0', ordFrozen: '0', fixedBal: '0', spotInUseAmt: '0', clSpotInUseAmt: '0' }],
};
const assignment = (venue: OkxDemo): HedgeAssignment => ({
  id: 'okx-btc-primary', pairId: pair.id, environment: 'AUTHENTICATED_DEMO', venue: 'okx-demo',
  accountId: venue.identity, targetRatio: '1', toleranceQty: '0', driftThresholdQty: '0.001', reservedSpotQty: '0.01',
});

test('OKX contract normalization converts contracts, book depth and net shorts to base quantity', () => {
  const spec = okxContractInstrument(contract, pair);
  assert.deepEqual(spec.instrument, {
    step: '0.01', priceStep: '0.1', minQty: '0.01', maxMarketQty: '100', minNotional: '0.000000000000000001', trading: true,
  });
  assert.equal(okxShortPosition([{
    instId: 'BTC-USDT-SWAP', instType: 'SWAP', posSide: 'net', mgnMode: 'cross', pos: '-4',
  }], spec), '0.04');
  const now = Date.now();
  assert.deepEqual(okxBook({ ts: String(now), bids: [['59990', '3', '0', '1']], asks: [['60010', '5', '0', '1']] },
    'BTC-USDT-SWAP', spec.face, now), {
    symbol: 'BTC-USDT-SWAP', observedAt: now,
    bids: [{ price: '59990', qty: '0.03' }], asks: [{ price: '60010', qty: '0.05' }],
  });
  assert.throws(() => okxShortPosition([{
    instId: 'BTC-USDT-SWAP', instType: 'SWAP', posSide: 'net', mgnMode: 'cross', pos: '4',
  }], spec), { code: 'UNSUPPORTED_ACCOUNT' });
  assert.equal(okxContractOrderSize('0.004', '0.1', '0.001'), '0.04');
  assert.throws(() => okxContractOrderSize('0.0045', '0.1', '0.001'), { code: 'QUANTITY_LIMIT' });
});

test('OKX inventory normalization rejects liabilities, frozen inventory and portfolio spot use', () => {
  assert.equal(okxWallet(balance, 'BTC'), '0.06');
  assert.equal(okxWallet({ details: [] }, 'BTC'), '0');
  assert.throws(() => okxWallet({ details: [{ ...balance.details[0], liab: '0.01' }] }, 'BTC'),
    { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => okxWallet({ details: [{ ...balance.details[0], frozenBal: '0.01' }] }, 'BTC'),
    { code: 'UNSUPPORTED_ACCOUNT' });
  assert.throws(() => okxWallet({ details: [{ ...balance.details[0], spotInUseAmt: '0.01' }] }, 'BTC'),
    { code: 'UNSUPPORTED_ACCOUNT' });
});

test('OKX Demo adapter pins simulation headers, signs exact paths and preserves contract identity through fills', async () => {
  const key = 'okx-fixture-key';
  const secret = 'okx-fixture-secret';
  const passphrase = 'okx-fixture-passphrase';
  const linkId = 'plumb2-' + 'a'.repeat(29);
  const clOrdId = 'p2' + 'a'.repeat(29);
  const now = Date.now();
  let creates = 0;
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, OKX_DEMO_HOST);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-simulated-trading'), '1');
    const isPublic = url.pathname.startsWith('/api/v5/public/') || url.pathname.startsWith('/api/v5/market/');
    if (isPublic) {
      assert.equal(headers.has('OK-ACCESS-KEY'), false);
    } else {
      const timestamp = headers.get('OK-ACCESS-TIMESTAMP')!;
      const body = init?.method === 'POST' ? String(init.body) : '';
      const expected = createHmac('sha256', secret)
        .update(timestamp + init?.method + url.pathname + url.search + body).digest('base64');
      assert.equal(headers.get('OK-ACCESS-KEY'), key);
      assert.equal(headers.get('OK-ACCESS-SIGN'), expected);
      assert.equal(headers.get('OK-ACCESS-PASSPHRASE'), passphrase);
    }
    let data: object[];
    switch (url.pathname) {
      case '/api/v5/account/config': data = [{ acctLv: '2', posMode: 'net_mode' }]; break;
      case '/api/v5/account/balance': data = [balance]; break;
      case '/api/v5/account/positions': data = [{
        instId: 'BTC-USDT-SWAP', instType: 'SWAP', posSide: 'net', mgnMode: 'cross', pos: '-8',
        liqPx: '66000', markPx: '60000',
      }]; break;
      case '/api/v5/public/instruments': data = [url.searchParams.get('instType') === 'SPOT' ? spot : contract]; break;
      case '/api/v5/market/ticker': data = [{ instId: url.searchParams.get('instId'), last: '60000', ts: String(now) }]; break;
      case '/api/v5/public/funding-rate': data = [{ instId: 'BTC-USDT-SWAP', fundingRate: '0.0001',
        fundingTime: String(now + 3_600_000), nextFundingTime: String(now + 9 * 3_600_000) }]; break;
      case '/api/v5/market/books': data = [{
        ts: String(now), bids: [['59990', '10', '0', '1']], asks: [['60010', '10', '0', '1']],
      }]; break;
      case '/api/v5/trade/orders-pending': data = []; break;
      case '/api/v5/trade/order': {
        if (init?.method === 'POST') {
          creates++;
          assert.deepEqual(JSON.parse(String(init.body)), {
            instId: 'BTC-USDT-SWAP', tdMode: 'cross', clOrdId, side: 'buy', posSide: 'net',
            ordType: 'ioc', px: '60300', sz: '2', reduceOnly: true,
          });
          data = [{ clOrdId, ordId: '123456789', sCode: '0', sMsg: '' }];
        } else {
          data = [{ instId: 'BTC-USDT-SWAP', clOrdId, ordId: '123456789', side: 'buy', posSide: 'net',
            reduceOnly: 'true', state: 'filled', accFillSz: '2', uTime: String(now) }];
        }
        break;
      }
      case '/api/v5/trade/fills-history': data = url.searchParams.get('instType') === 'SPOT' ? [{
        instId: 'BTC-USDT', ordId: '123456788', side: 'sell', tradeId: '9870', fillSz: '0.02', fillPx: '60000', ts: String(now),
      }] : [
        { instId: 'BTC-USDT-SWAP', ordId: '123456789', side: 'buy', tradeId: '9871', fillSz: '1', fillPx: '60002', ts: String(now) },
        { instId: 'BTC-USDT-SWAP', ordId: '123456789', side: 'buy', tradeId: '9872', fillSz: '1', fillPx: '60003', ts: String(now) },
      ]; break;
      default: throw new Error(`Unhandled OKX fixture route ${url.pathname}`);
    }
    return Response.json({ code: '0', msg: '', data });
  };
  const venue = new OkxDemo(key, secret, passphrase, transport);
  const hedge = assignment(venue);
  const reads = await venue.readAssignedHedges([hedge]);
  assert.equal(reads[0]?.observation.spotQty, '0.06');
  assert.equal(reads[0]?.observation.shortQty, '0.08');
  assert.deepEqual(reads[0]?.contract, { basePerContract: '0.01', baseQuantityStep: '0.01' });
  const observed = reads[0]!.observation;
  const fills = await venue.executionEvidence(hedge, now - 1_000, Date.now());
  const spotChange = deriveRiskEvent({ id: 'okx-spot-drift', assignment: hedge, before: { ...observed, spotQty: '0.08' },
    after: observed, evidence: fills, now: Date.now() });
  assert.equal(spotChange?.cause, 'VERIFIED_SPOT_EXECUTION');
  assert.deepEqual(spotChange?.evidenceIds, ['spot-9870']);
  const shortChange = deriveRiskEvent({ id: 'okx-short-repair', assignment: hedge, before: observed,
    after: { ...observed, shortQty: '0.06' }, evidence: fills, now: Date.now() });
  assert.equal(shortChange?.cause, 'VERIFIED_DERIVATIVE_EXECUTION');
  assert.deepEqual(shortChange?.evidenceIds, ['swap-9871', 'swap-9872']);
  const risk = await venue.readV3RiskObservation(hedge);
  assert.deepEqual({ ...risk,
    funding: risk.funding && { ...risk.funding, observedAt: now },
    liquidation: risk.liquidation && { ...risk.liquidation, observedAt: now },
  }, {
    spotPrice: { price: '60000', observedAt: now, source: 'OKX_SPOT_TICKER' },
    perpetualPrice: { price: '60000', observedAt: now, source: 'OKX_SWAP_TICKER' },
    funding: { rate: '0.0001', intervalHours: 8, nextFundingAt: now + 9 * 3_600_000,
      observedAt: now, source: 'OKX_PUBLIC_FUNDING_RATE', kind: 'CURRENT' },
    liquidation: { liquidationPrice: '66000', markPrice: '60000', observedAt: now,
      source: 'OKX_DEMO_ACCOUNT_POSITION', marginMode: 'CROSS' },
  });
  assert.ok(risk.funding!.observedAt >= now);
  assert.ok(risk.liquidation!.observedAt >= now);
  const preview = await venue.repairQuote(hedge, {
    maxBookAgeMs: 2_000, maxSlippageBps: '50', maxFeeBps: '20', maxNotionalUsdt: '5000',
  }, '5');
  assert.equal(preview.quote.qty, '0.02');
  assert.equal(await venue.submitAssignedReduceShort(hedge, '0.02', linkId, '50', '60300'), '123456789');
  const evidence = await venue.assignedOrderEvidence(hedge, linkId, '123456789', now - 1_000);
  assert.equal(evidence.state, 'FILLED');
  assert.equal(evidence.cumulativeQty, '0.02');
  assert.deepEqual(evidence.fills.map(fill => fill.qty), ['0.01', '0.01']);
  assert.equal(creates, 1);
});

test('OKX Demo transport treats write transport failures as ambiguous and rejects account-mode mismatch', async () => {
  const failed = new OkxDemo('key', 'secret', 'pass', async () => { throw new Error('lost'); });
  await assert.rejects(failed.submitAssignedSpotReduction({
    ...assignment(failed), venue: 'okx-demo', accountId: failed.identity,
  }, '0.01', 'plumb2-' + 'b'.repeat(29), '10', '59000'), { code: 'AMBIGUOUS_TRANSPORT' });

  const wrongEnvironment = new OkxDemo('key', 'secret', 'pass', async () =>
    Response.json({ code: '50101', msg: 'environment mismatch', data: [] }, { status: 401 }));
  await assert.rejects(wrongEnvironment.readAssignedHedges([assignment(wrongEnvironment)]), { code: 'AUTH_ERROR' });

  const wrongMode = new OkxDemo('key', 'secret', 'pass', async input => {
    const path = new URL(String(input)).pathname;
    const data = path === '/api/v5/account/config' ? [{ acctLv: '2', posMode: 'long_short_mode' }]
      : path === '/api/v5/account/balance' ? [balance]
      : path === '/api/v5/account/positions' ? []
      : path === '/api/v5/market/ticker' ? [{ instId: 'BTC-USDT-SWAP', last: '60000', ts: String(Date.now()) }]
      : [contract];
    return Response.json({ code: '0', msg: '', data });
  });
  await assert.rejects(wrongMode.readAssignedHedges([assignment(wrongMode)]), { code: 'UNSUPPORTED_ACCOUNT' });

  const portfolioMode = new OkxDemo('key', 'secret', 'pass', async input => {
    const path = new URL(String(input)).pathname;
    const data = path === '/api/v5/account/config' ? [{ acctLv: '4', posMode: 'net_mode' }]
      : path === '/api/v5/account/balance' ? [balance]
      : path === '/api/v5/account/positions' ? []
      : path === '/api/v5/market/ticker' ? [{ instId: 'BTC-USDT-SWAP', last: '60000', ts: String(Date.now()) }]
      : [contract];
    return Response.json({ code: '0', msg: '', data });
  });
  await assert.rejects(portfolioMode.readAssignedHedges([assignment(portfolioMode)]), { code: 'UNSUPPORTED_ACCOUNT' });
});
