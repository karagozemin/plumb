import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';

const app = process.env.PLUMB_URL ?? 'http://127.0.0.1:5173/';
const output = resolve(process.argv[2] ?? 'docs/evidence');
const modes = await (await fetch(new URL('/api/modes', app))).json();
const browser = await openBrowser();
const { send, evaluate, resize, problems } = browser;
try {
  async function until(expression, label) {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const result = await evaluate(expression).catch(() => undefined);
      if (result) return;
      await wait(120);
    }
    assert.fail(label + ' timed out');
  }
  const screen = code => until(`document.querySelector('#lens')?.dataset.screen === '${code}'`, code);
  const click = id => evaluate(`document.querySelector('#${id}').click()`);
  await mkdir(output, { recursive: true });
  async function picture(file) {
    const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    await writeFile(join(output, file + '.png'), Buffer.from(data, 'base64'));
  }

  await resize(1440, 1050);
  await send('Page.navigate', { url: app });
  await screen('monitor');
  await picture('companion-monitor');
  await click('break');
  await screen('alert');
  assert.equal(await evaluate("document.querySelector('#net-usdt').textContent"), '−4,000');
  assert.equal(await evaluate("document.querySelector('#match').textContent"), '60%');
  await picture('companion-alert');
  await click('tap');
  await screen('detail');
  await click('tap');
  await screen('preview');
  await click('tap');
  await screen('confirm');
  await click('tap');
  await screen('detail');
  assert.equal(await evaluate("document.querySelector('#receipt-body').hidden"), true);
  await click('tap');
  await screen('preview');
  await click('tap');
  await screen('confirm');
  await click('swipe');
  await screen('armed');
  await click('tap');
  await screen('verified');
  assert.equal(await evaluate("document.querySelector('#receipt-tag').textContent"), 'PAPER DEMO · VERIFIED');
  await evaluate("document.getElementById('fill-details').open = true; document.getElementById('receipt-title').scrollIntoView()");
  await picture('companion-receipt');
  await click('demo-tab');
  await until("!document.querySelector('#setup').hidden", 'Demo diagnostics');
  if (modes.demoConfigured) {
    await until("!document.querySelector('#unlock').hidden && document.querySelector('#lens-title').textContent === 'ACCOUNT LOCKED'",
      'Configured Demo account requires its own unlock');
  } else {
    await until("document.querySelector('#setup-status').textContent.includes('Configure a Demo Trading key')", 'Missing Demo credentials message');
  }
  await click('paper-tab');
  await screen('verified');
  await resize(390, 844);
  assert.equal(await evaluate('window.innerWidth'), 390);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
  await evaluate('window.scrollTo(0, 0)');
  await picture('companion-mobile');
  assert.deepEqual(problems, []);
  console.log('Chrome passed Paper Demo, cancellation, receipt, Demo setup and 390 px layout.');
} finally {
  await browser.close();
}
