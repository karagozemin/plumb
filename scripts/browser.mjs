import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export async function openBrowser() {
  const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = await mkdtemp(join(tmpdir(), 'plumb-chrome-'));
  const chromeProcess = spawn(chrome, [
    '--headless', '--remote-debugging-port=0', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-component-update', '--disk-cache-size=1048576',
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const problems = [];
  let socket;
  async function close() {
    socket?.close();
    if (chromeProcess.exitCode === null) {
      chromeProcess.kill('SIGTERM');
      await Promise.race([new Promise(resolve => chromeProcess.once('exit', resolve)), wait(1_200)]);
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
  try {
    const port = await Promise.race([
      new Promise((resolve, reject) => {
        chromeProcess.once('error', reject);
        chromeProcess.once('exit', code => reject(new Error('Chrome exited with code ' + code)));
        chromeProcess.stderr.setEncoding('utf8').on('data', chunk => {
          const found = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(chunk);
          if (found) resolve(found[1]);
        });
      }),
      wait(8_000, undefined, { ref: false }).then(() => { throw new Error('Chrome debugging loopback did not open.'); }),
    ]);
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    const pending = new Map();
    let id = 0;
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') problems.push(message.params.exceptionDetails.text);
      const listener = pending.get(message.id);
      if (!listener) return;
      pending.delete(message.id);
      if (message.error) listener.reject(new Error(message.error.message));
      else listener.resolve(message.result);
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const sequence = ++id;
      pending.set(sequence, { resolve, reject });
      socket.send(JSON.stringify({ id: sequence, method, params }));
    });
    const evaluate = async expression => {
      const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.text);
      return answer.result.value;
    };
    const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Runtime.enable');
    return { send, evaluate, resize, problems, close };
  } catch (error) {
    await close();
    throw error;
  }
}
