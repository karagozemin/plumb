import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';

const app = process.env.PLUMB_URL ?? 'http://127.0.0.1:5181/';
const output = process.argv[2];
const browser = await openBrowser();
const { send, evaluate, resize, problems } = browser;

async function until(expression, label) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return;
    await wait(120);
  }
  assert.fail(label + ' timed out.');
}

const screen = code => until(`document.querySelector('#lens')?.dataset.screen === '${code}'`, code);
async function click(id) {
  const position = await evaluate(`(() => {
    const button = document.getElementById('${id}');
    if (!button || !button.offsetWidth || button.disabled) return null;
    button.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const rect = button.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(position, id + ' must be visible and enabled');
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...position });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...position });
}
async function screenshot(name) {
  if (!output) return;
  await mkdir(output, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(join(output, name + '.png'), Buffer.from(data, 'base64'));
}

try {
  await resize(1440, 1050);
  await send('Page.navigate', { url: app });
  await screen('risk-radar');
  assert.equal(await evaluate("document.querySelector('#demo-tab').offsetParent === null"), true);
  assert.equal(await evaluate("document.querySelector('#lens-mode').textContent"), 'PAPER DEMO');
  await until("document.querySelector('.flight-photo').naturalWidth > 0", 'Optics cover');
  await until("document.querySelector('.brand-emblem img').naturalWidth === 512", 'Brand emblem');
  assert.equal(await evaluate("document.querySelector('.flight-emblem img').naturalWidth"), 512);
  await until("document.querySelector('#flight-match').textContent === '100%'", 'Session preview');
  await screenshot('hosted-monitor');
  await evaluate("document.querySelector('.primary-link').click()");
  await until("document.querySelector('#app').dataset.view === 'simulator' && document.querySelector('#break').offsetWidth > 0", 'Guided simulator navigation');
  assert.equal(await evaluate("document.querySelectorAll('.scenario-chip').length"), 10);
  await evaluate("document.querySelector('.scenario-chip[data-scenario=ambiguous-response]').click()");
  assert.match(await evaluate("document.querySelector('#v3-scenario-result').textContent"), /Ambiguous order response/);
  assert.equal(await evaluate("document.querySelector('.scenario-chip[aria-pressed=true]').dataset.scenario"), 'ambiguous-response');
  await click('break');
  await screen('alert');
  assert.equal(await evaluate("document.getElementById('net-usdt').textContent"), '−4,000');
  assert.equal(await evaluate("document.getElementById('match').textContent"), '60%');
  await screenshot('hosted-alert');
  await click('tap');
  await screen('detail');
  await evaluate(`document.querySelector('.lens-shell').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`);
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
  assert.equal(await evaluate("document.querySelector('#swipe').textContent"), 'Select confirm');
  assert.equal(await evaluate("document.querySelector('#tap').textContent"), 'Cancel repair');
  await click('swipe');
  await screen('armed');
  await screenshot('hosted-confirm');
  await click('tap');
  await screen('execution-SUBMITTING');
  await screen('execution-ACCEPTED');
  assert.equal(await evaluate("document.querySelector('#scenario').getAttribute('aria-busy')"), 'true');
  assert.equal(await evaluate("document.querySelectorAll('#scenario > .actions > button:not([hidden]):enabled').length"), 0);
  await screen('verified');
  assert.equal(await evaluate("document.querySelector('#receipt-tag').textContent"), 'PAPER DEMO · VERIFIED');
  assert.match(await evaluate("document.querySelector('#receipt-after').textContent"), /0\.060.*0\.060.*0\.00 USDT/);
  assert.equal(await evaluate("document.querySelectorAll('.session-progress [aria-current=step]')[0].textContent"), 'Verified');
  await evaluate("document.querySelector('#execution-history').open = true");
  await until("document.querySelector('#history-list').textContent.includes('VERIFIED')", 'Execution history');
  assert.equal(await evaluate("document.querySelectorAll('#recovery-timeline time').length"), 3);
  await screenshot('hosted-restored');
  await resize(390, 844);
  await wait(150);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true);
  await screenshot('hosted-mobile');
  for (const width of [320, 768, 1024]) {
    await resize(width, 900);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true, width + ' px layout');
  }
  await resize(390, 844);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.hanging-weight')).transitionDuration"), '0s');
  await click('tap');
  await screen('receipt');
  assert.match(await evaluate("document.querySelector('.inline-receipt').textContent"), /0.040 BTC.*0.00 USDT/);
  await click('reset');
  await screen('risk-radar');
  assert.equal(await evaluate("document.querySelector('#receipt-body').hidden"), true);
  await evaluate("document.querySelector('.site-nav a[data-view=lab]').click()");
  await until("document.querySelector('#app').dataset.view === 'lab'", 'Lab navigation');
  await evaluate(`document.querySelector('#lab details').open = true;
    document.querySelector('#lab-form').requestSubmit();`);
  await until("document.querySelectorAll('#lab-portfolio li').length === 1", 'Saved paper hedge');
  await click('lab-preview');
  assert.match(await evaluate("document.querySelector('#lab-preview-terms').textContent"), /0\.040 BTC/);
  await click('lab-confirm');
  assert.equal(await evaluate("document.querySelector('#lab-form [name=spot]').value"), '0.06');
  assert.equal(await evaluate("document.querySelector('#lab-match').textContent"), '100.00%');
  await evaluate("document.querySelector('.site-nav a[data-view=simulator]').click()");
  await until("document.querySelector('#app').dataset.view === 'simulator'", 'Return to simulator');
  await evaluate(`const node = document.querySelector('.paper-queries'); node.open = true;
    node.querySelector('input').value = 'Net exposure'; node.querySelector('form').requestSubmit();`);
  await until("document.querySelector('.paper-queries output').textContent.includes('0.00 USDT')", 'Read-only hedge response');
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(entry => new URL(entry.name).pathname.startsWith('/api/'))"), false);
  assert.deepEqual(problems, []);
  const recap = await fetch(new URL('media/bybit-recap.mp4', app), { method: 'HEAD' });
  assert.equal(recap.status, 200);
  assert.match(recap.headers.get('content-type') || '', /video\/mp4/);
  const emblem = await fetch(new URL('plumb-emblem.png', app), { method: 'HEAD' });
  assert.equal(emblem.status, 200);
  assert.match(emblem.headers.get('content-type') || '', /image\/png/);
  const api = await fetch(new URL('api/demo/status', app));
  if (api.status === 200) {
    assert.match(api.headers.get('content-type') || '', /text\/html/);
    assert.doesNotMatch(await api.text(), /demoConfigured|BYBIT_DEMO_API_KEY|OKX_DEMO_API_KEY/);
  } else assert.equal(api.status, 404);
  console.log('Hosted Paper Demo verified through reset, drift, cancel, confirmation, receipt and mobile layout.');
} finally {
  await browser.close();
}
