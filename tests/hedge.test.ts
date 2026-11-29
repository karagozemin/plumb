import test from 'node:test';
import assert from 'node:assert/strict';
import { decimal, isFresh, measure, planRepair } from '../shared/hedge.ts';
import { STALE_MS } from '../shared/types.ts';
import { clock, snapshot } from './fixtures.ts';

test('T01 balanced positions yield 100% quantity match and exact gross exposure', () => {
  const risk = measure(snapshot({ spotQty: '0.100', shortQty: '0.100' }), '0');
  assert.equal(risk.state, 'BALANCED');
  assert.equal(risk.matchedPct, '100.000000');
  assert.equal(risk.netUsdt, '0');
  assert.equal(risk.grossUsdt, '20000');
});

test('T02 a spot change at constant price reveals signed short risk and stress', () => {
  assert.deepEqual(measure(snapshot(), '0'), {
    state: 'SHORT_EXCESS', matchedPct: '60.000000', mismatchPct: '40.000000',
    netBtc: '-0.04', netUsdt: '-4000', grossUsdt: '16000', stressUsdt: '-200',
  });
});

test('T03 spot excess is positive, exposed and read-only', () => {
  const s = snapshot({ spotQty: '0.1', shortQty: '0.06' });
  assert.equal(measure(s, '0').netUsdt, '4000');
  assert.equal(measure(s, '0').state, 'SPOT_EXCESS');
  assert.throws(() => planRepair(s, '0', '5000'), { code: 'NO_REPAIR' });
});

test('T04 flat has no score, while one-legged exposure has zero match', () => {
  const flat = measure(snapshot({ spotQty: '0', shortQty: '0' }), '0');
  assert.equal(flat.state, 'FLAT');
  assert.equal(flat.matchedPct, null);
  assert.equal(measure(snapshot({ spotQty: '0' }), '0').matchedPct, '0.000000');
  assert.equal(measure(snapshot({ shortQty: '0' }), '0').matchedPct, '0.000000');
});

test('T05 normalized amounts reject malformed strings and numbers', () => {
  for (const value of [null, undefined, 0, '', 'NaN', '1e-5', ' 0.1 ', '-1', '0.0000000000000000001']) {
    assert.throws(() => decimal(value), { code: 'MALFORMED_DATA' });
  }
  assert.throws(() => measure(snapshot({ refPrice: '0' }), '0'), { code: 'MALFORMED_DATA' });
});

test('T06 floor to quantity step and retain an exact residual', () => {
  const s = snapshot({ spotQty: '0.06015' });
  assert.deepEqual(planRepair(s, '0', '5000'), {
    qty: '0.039', expectedNetBtc: '-0.00085', expectedNetUsdt: '-85', estimatedOrderUsdt: '3900',
  });
  assert.equal(measure(snapshot({ shortQty: '0.061', spotQty: '0.06015' }), '0.001').state, 'BALANCED');
  assert.equal(measure(snapshot({ shortQty: '0.061', spotQty: '0.06015' }), '0.001').netUsdt, '-85');
});

test('T06 minimum size, market max and notional constraints block without rounding up', () => {
  assert.throws(() => planRepair(snapshot({ spotQty: '0.0995' }), '0', '5000'), { code: 'BELOW_MINIMUM' });
  assert.throws(() => planRepair(snapshot(), '0', '4000'), { code: 'ABOVE_CAP' });
  const base = snapshot();
  assert.throws(() => planRepair({ ...base, instrument: { ...base.instrument, minNotional: '4001' } }, '0', '5000'),
    { code: 'BELOW_MINIMUM' });
  assert.throws(() => planRepair({ ...base, instrument: { ...base.instrument, maxMarketQty: '0.03' } }, '0', '5000'),
    { code: 'QUANTITY_LIMIT' });
});

test('T07 freshness uses oldest required observation and validates skew', () => {
  assert.equal(isFresh(snapshot(), clock.epoch + STALE_MS), true);
  assert.equal(isFresh(snapshot(), clock.epoch + STALE_MS + 1), false);
  assert.equal(isFresh(snapshot({ spotObservedAt: clock.epoch - 3_001 }), clock.epoch), false);
  assert.equal(isFresh(snapshot({ instrumentObservedAt: NaN }), clock.epoch), false);
  assert.equal(isFresh(snapshot(), clock.epoch - 1), false);
});
