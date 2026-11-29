import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { DEMO_PRIVATE_STREAM, watchDemoAccount } from '../server/bybit-stream.ts';

class SocketFixture extends EventTarget {
  readonly sent: { op: string; args: unknown[] }[] = [];
  closed = false;
  send(message: string) { this.sent.push(JSON.parse(message)); }
  close() { this.closed = true; this.dispatchEvent(new Event('close')); }
  message(value: object) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(value) })); }
}

test('Private Demo notifications authenticate on the Demo stream and only hint at relevant changes', () => {
  const socket = new SocketFixture();
  let now = 1_795_968_000_000;
  let hints = 0;
  const stop = watchDemoAccount('test-key', 'test-secret', () => { hints++; }, {
    now: () => now,
    connect: url => {
      assert.equal(url, DEMO_PRIVATE_STREAM);
      return socket as unknown as WebSocket;
    },
  });
  try {
    socket.dispatchEvent(new Event('open'));
    const expires = now + 5_000;
    assert.deepEqual(socket.sent[0], { op: 'auth', args: ['test-key', expires,
      createHmac('sha256', 'test-secret').update('GET/realtime' + expires).digest('hex')] });
    socket.message({ topic: 'execution.spot', data: [{ symbol: 'BTCUSDT' }] });
    assert.equal(hints, 0);
    socket.message({ op: 'auth', success: true });
    assert.deepEqual(socket.sent[1], { op: 'subscribe', args: ['execution.spot', 'execution.linear', 'position.linear', 'wallet'] });
    socket.message({ op: 'subscribe', success: true });
    socket.message({ topic: 'position.linear', data: [{ symbol: 'ETHUSDT' }] });
    assert.equal(hints, 0);
    socket.message({ topic: 'execution.spot', data: [{ symbol: 'BTCUSDT' }] });
    socket.message({ topic: 'execution.linear', data: [{ symbol: 'BTCUSDT' }] });
    assert.equal(hints, 1);
    now += 1_300;
    socket.message({ topic: 'wallet', data: [{ accountType: 'UNIFIED' }] });
    assert.equal(hints, 2);
  } finally {
    stop();
  }
  assert.equal(socket.closed, true);
});
