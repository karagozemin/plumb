import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';

const app = process.env.PLUMB_URL ?? 'http://127.0.0.1:5173/';
const token = process.env.PLUMB_DEMO_ACCESS_TOKEN;
assert.ok(token && token.length >= 32, 'A local PLUMB unlock token is required.');
const browser = await openBrowser();
const { send, evaluate, resize, problems } = browser;

async function until(expression, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return;
    await wait(150);
  }
  assert.fail(label + ' timed out.');
}

try {
  await resize(1440, 1000);
  await send('Page.navigate', { url: app });
  await until("document.querySelector('#paper-tab')?.offsetWidth > 0", 'Companion');
  await evaluate("document.querySelector('#demo-tab').click()");
  await until("document.querySelector('#unlock')?.offsetWidth > 0", 'Demo unlock');
  await evaluate(`(() => { const field = document.querySelector('#unlock-code'); field.value = ${JSON.stringify(token)};
    field.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#unlock').requestSubmit(); })()`);
  await until("document.querySelector('#radar-strip')?.textContent.includes('ETH')", 'Authenticated OKX Risk Radar');
  await until("document.querySelector('#advanced-risk:not([hidden])')?.textContent.includes('Current funding')", 'Advanced risk panel');
  assert.match(await evaluate("document.querySelector('#advanced-risk-source').textContent"), /ETH.*AUTH DEMO/);
  assert.match(await evaluate("document.querySelector('#advanced-funding').textContent"), /% \/ 8h/);
  assert.match(await evaluate("document.querySelector('#advanced-liquidation').textContent"), /CROSS/);
  assert.equal(await evaluate("document.querySelector('#voice-mic').offsetParent !== null"), true);
  assert.match(await evaluate("document.querySelector('#voice-device').textContent"), /whisper\.cpp\/local/);
  assert.deepEqual(problems, []);
  console.log('Authenticated OKX Demo UI verified with signed carry/margin context and local Whisper availability.');
} finally {
  await browser.close();
}
