import { createHmac } from 'node:crypto';
import { SYMBOL } from '../shared/types.ts';

export const DEMO_PRIVATE_STREAM = 'wss://stream-demo.bybit.com/v5/private';
const TOPICS = ['execution.spot', 'execution.linear', 'position.linear', 'wallet'];

type Socket = Pick<WebSocket, 'addEventListener' | 'send' | 'close'>;
type Options = { connect?: (url: string) => Socket; now?: () => number };

function record(data: unknown): Record<string, unknown> | null {
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

export function watchDemoAccount(key: string, secret: string, onAccountChange: () => void, options: Options = {}): () => void {
  const connect = options.connect ?? (url => new WebSocket(url));
  const now = options.now ?? Date.now;
  let stopped = false;
  let socket: Socket | null = null;
  let stopCurrent: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = 2_000;

  function schedule(): void {
    if (stopped) return;
    retry = setTimeout(open, delay).unref();
    delay = Math.min(delay * 2, 30_000);
  }

  function open(): void {
    if (stopped) return;
    let ws: Socket;
    try { ws = connect(DEMO_PRIVATE_STREAM); }
    catch { schedule(); return; }
    socket = ws;
    let authenticated = false;
    let subscribed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let lastMessage = now();
    let lastHint = -Infinity;
    const timeout = setTimeout(() => reset(), 10_000).unref();

    function reset(): void {
      if (socket !== ws) return;
      socket = null;
      stopCurrent = undefined;
      clearTimeout(timeout);
      clearInterval(heartbeat);
      try { ws.close(); } catch { /* Closed by the venue. */ }
      schedule();
    }

    function send(value: object): void {
      try { ws.send(JSON.stringify(value)); } catch { reset(); }
    }

    ws.addEventListener('open', () => {
      if (socket !== ws) return;
      const expires = now() + 5_000;
      const signature = createHmac('sha256', secret).update('GET/realtime' + expires).digest('hex');
      send({ op: 'auth', args: [key, expires, signature] });
    });
    ws.addEventListener('message', event => {
      if (socket !== ws || typeof event.data !== 'string' || event.data.length > 256_000) return;
      let value: Record<string, unknown> | null;
      try { value = record(JSON.parse(event.data)); } catch { return; }
      if (!value) return;
      lastMessage = now();
      if (value.op === 'auth') {
        if (value.success !== true) { reset(); return; }
        if (!authenticated) send({ op: 'subscribe', args: TOPICS });
        authenticated = true;
        return;
      }
      if (value.op === 'subscribe') {
        if (!authenticated) return;
        if (value.success !== true) { reset(); return; }
        if (subscribed) return;
        subscribed = true;
        delay = 2_000;
        clearTimeout(timeout);
        heartbeat = setInterval(() => {
          if (now() - lastMessage > 50_000) reset();
          else send({ op: 'ping' });
        }, 20_000).unref();
        return;
      }
      const topic = value.topic;
      if (!subscribed || typeof topic !== 'string' || !TOPICS.includes(topic) ||
          !Array.isArray(value.data) || !value.data.length) return;
      const relevant = topic === 'wallet' || value.data.some(item => record(item)?.symbol === SYMBOL);
      if (relevant && now() - lastHint >= 1_200) {
        lastHint = now();
        onAccountChange();
      }
    });
    ws.addEventListener('error', reset);
    ws.addEventListener('close', reset);
    stopCurrent = reset;
  }

  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    stopCurrent?.();
  };
}
