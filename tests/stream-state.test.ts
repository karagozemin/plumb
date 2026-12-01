import assert from 'node:assert/strict';
import test from 'node:test';
import { ReconciledStream } from '../shared/stream-state.ts';

test('stream applies an ordered delta once and requires a REST snapshot after sequence gaps', () => {
  const stream = new ReconciledStream<{ qty: number }>(1_000);
  stream.snapshot({ qty: 1 }, 10, 9_900, 10_000);
  assert.equal(stream.delta('fill:11', 11, 10_100, 10_100, value => ({ qty: value.qty - .1 })), true);
  assert.equal(stream.delta('fill:11', 11, 10_100, 10_100, value => ({ qty: value.qty - .1 })), false);
  assert.equal(stream.current(10_200).qty, .9);
  assert.throws(() => stream.delta('fill:13', 13, 10_300, 10_300, value => value), /sequence/);
  assert.equal(stream.health(10_300).pollingRequired, true);
  assert.throws(() => stream.current(10_300), /stale stream data/);
});

test('disconnected streams are never fresh and reconnect backoff is bounded', () => {
  const stream = new ReconciledStream<{ qty: number }>(1_000);
  stream.snapshot({ qty: 1 }, 0, 10_000, 10_000);
  stream.disconnect();
  assert.equal(stream.health(10_100).fresh, false);
  assert.equal(stream.health(10_100).reconnectDelayMs, 1_000);
  for (let i = 0; i < 20; i++) stream.disconnect();
  assert.equal(stream.health(10_100).reconnectDelayMs, 30_000);
  stream.snapshot({ qty: .8 }, 20, 10_200, 10_200);
  assert.equal(stream.health(10_200).reconnectDelayMs, 500);
});

test('stream freshness expires independently of connection state', () => {
  const stream = new ReconciledStream<{ qty: number }>(1_000);
  stream.snapshot({ qty: 1 }, 1, 10_000, 10_000);
  stream.heartbeat(10_500);
  assert.equal(stream.health(10_900).fresh, true);
  assert.equal(stream.health(11_100).fresh, false);
});
