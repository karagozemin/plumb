import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { openBrowser } from './browser.mjs';
import { BybitDemo, DEMO_HOST } from '../server/bybit.ts';
import { D, isFresh } from '../shared/hedge.ts';

const env = parseEnv(await readFile('.env', 'utf8'));
const target = new URL('http://127.0.0.1:' + (env.PORT || '5173'));
const simulator = 'http://127.0.0.1:' + Number(process.env.EVEN_AUTOMATION_PORT ?? 9898);
const output = resolve(process.argv[2] ?? 'docs/evidence/plumb-bybit-demo.mp4');
const baselineQty = new D(process.env.PLUMB_DEMO_HEDGE_BTC ?? '0.010');
const imbalanceQty = new D(process.env.PLUMB_DEMO_IMBALANCE_BTC ?? '0.004');
assert.ok(baselineQty.gt(imbalanceQty) && imbalanceQty.gt(0));
assert.ok(env.PLUMB_DEMO_ACCESS_TOKEN?.length >= 32, 'Configure the local Demo unlock code.');
const fps = 5;
const codec = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-threads', '2', '-pix_fmt', 'yuv420p'];

async function status() {
  const response = await fetch(new URL('/api/demo/status', target), {
    headers: { Authorization: 'Bearer ' + env.PLUMB_DEMO_ACCESS_TOKEN }, signal: AbortSignal.timeout(5_000),
  });
  assert.ok(response.ok, 'PLUMB Demo diagnostics returned HTTP ' + response.status);
  return response.json();
}

async function framebuffer() {
  const response = await fetch(simulator + '/api/screenshot/glasses', { signal: AbortSignal.timeout(4_000) });
  assert.ok(response.ok, 'Official simulator framebuffer unavailable.');
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(data.readUInt32BE(16), 576);
  assert.equal(data.readUInt32BE(20), 288);
  return data;
}

function run(program, args, input) {
  const result = spawnSync(program, args, { input, maxBuffer: 4_000_000 });
  assert.equal(result.error, undefined, program + ' is required for recording.');
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout.toString();
}

function sameQuantity(a, b) { return new D(a).eq(b); }
function point(snapshot, risk) {
  return {
    at: new Date(snapshot.observedAt).toISOString(),
    spotBtc: snapshot.spotQty, shortBtc: snapshot.shortQty, indexUsdt: snapshot.refPrice,
    netBtc: risk.netBtc, netUsdt: risk.netUsdt, matchPct: risk.matchedPct,
  };
}

async function independentlyVerify(started, execution) {
  const venue = new BybitDemo(env.BYBIT_DEMO_API_KEY, env.BYBIT_DEMO_API_SECRET, (url, init) => {
    assert.equal(new URL(url).origin, DEMO_HOST);
    assert.equal(init?.method, 'GET');
    return fetch(url, init);
  });
  const snapshot = await venue.read();
  assert.ok(isFresh(snapshot, Date.now()));
  assert.ok(sameQuantity(snapshot.shortQty, execution.after.shortQty));
  assert.ok(sameQuantity(snapshot.spotQty, execution.after.spotQty));
  assert.equal(snapshot.openOrders.length, 0);
  let sales = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    sales = await venue.btcSpotSalesSince(started);
    if (sales.length) break;
    await wait(1_000);
  }
  const distinct = [...new Map(sales.map(fill => [fill.id, fill])).values()];
  assert.equal(new Set(distinct.map(fill => fill.orderId)).size, 1, 'Expected one separate spot sale in the recording window.');
  assert.ok(distinct.every(fill => fill.at <= execution.startedAt + 5_000), 'Spot sale must precede repair.');
  assert.ok(distinct.reduce((sum, fill) => sum.plus(fill.qty), new D(0)).eq(imbalanceQty));
  return { spotSale: { orderId: distinct[0].orderId, executionRecords: distinct },
    independentSnapshot: { at: new Date(snapshot.observedAt).toISOString(), spotBtc: snapshot.spotQty,
      shortBtc: snapshot.shortQty, indexUsdt: snapshot.refPrice } };
}

const initial = await status();
assert.equal(initial.mode, 'demo');
assert.equal(initial.connection, 'FRESH');
assert.equal(initial.registered, true, 'Register both legs from the simulator before recording.');
assert.equal(initial.risk.state, 'BALANCED');
assert.ok(sameQuantity(initial.snapshot.spotQty, baselineQty));
assert.ok(sameQuantity(initial.snapshot.shortQty, baselineQty));
const visible = run('tesseract', ['stdin', 'stdout', '--psm', '6'], await framebuffer());
assert.match(visible, /BYBIT DEMO[\s\S]*100% MATCHED/i, 'Show the balanced Bybit Demo screen in the official simulator.');

const directory = await mkdtemp(join(tmpdir(), 'plumb-bybit-record-'));
let browser;
let encoder;
let retainCapture = false;
try {
  browser = await openBrowser();
  const { send, evaluate } = browser;
  await browser.resize(1440, 1050);
  await send('Page.setBypassCSP', { enabled: true });
  const tab = new URL(target);
  tab.hash = 'mode=demo';
  await send('Page.navigate', { url: tab.href });
  let pageReady = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    pageReady = await evaluate(`document.readyState === 'complete' && location.origin === ${JSON.stringify(target.origin)}`)
      .catch(() => false);
    if (pageReady) break;
    await wait(150);
  }
  assert.ok(pageReady, 'The local companion did not load.');
  await evaluate(`sessionStorage.setItem('plumb-demo-auth', ${JSON.stringify(env.PLUMB_DEMO_ACCESS_TOKEN)}); true`);
  await send('Page.reload');
  let ready = false;
  for (let attempt = 0; attempt < 45; attempt++) {
    ready = await evaluate("document.querySelector('#lens-mode')?.textContent === 'BYBIT DEMO' && document.querySelector('#state')?.textContent === 'Balanced'").catch(() => false);
    if (ready) break;
    await wait(150);
  }
  assert.ok(ready, 'Companion never displayed the Demo baseline.');
  await evaluate(`(() => {
    const css = document.createElement('style');
    css.textContent = '#lens{position:relative}#live-frame{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#101810;filter:brightness(1.6)}#bridge{display:none}.lens-section .section-head::after{content:"OFFICIAL EVEN HUB SIMULATOR";font:700 10px ui-monospace,monospace;color:#425234}#live-caption{position:fixed;z-index:10;bottom:20px;left:50%;transform:translateX(-50%);width:1166px;background:#202820;color:#fbfaf5;border-bottom:3px solid #c8d685;padding:15px 21px;font:600 18px system-ui,sans-serif;box-shadow:0 6px 24px #1d211a30}';
    document.head.append(css);
    const img = document.createElement('img'); img.id = 'live-frame';
    img.alt = 'Official Even Hub simulator framebuffer'; document.getElementById('lens').append(img);
    const caption = document.createElement('aside'); caption.id = 'live-caption'; document.body.append(caption);
    return true;
  })()`);

  const raw = join(directory, 'capture.mp4');
  encoder = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps),
    '-vcodec', 'mjpeg', '-i', 'pipe:0', ...codec, '-g', String(fps * 2),
    '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-y', raw], { stdio: ['pipe', 'ignore', 'inherit'] });
  retainCapture = true;
  const encoded = once(encoder, 'exit');
  const started = Date.now();
  let frames = 0;
  let caption = '';
  let alert = null;
  let preview = null;
  let executionStarted = null;
  let restored = null;
  let receipt = null;
  const start = performance.now();
  console.log('CAPTURING: balanced Bybit Demo baseline. The next spot sale should be placed separately in Bybit Demo.');
  for (let slot = 0; slot < 12 * 60 * fps; slot++) {
    const delay = start + slot * 1000 / fps - performance.now();
    if (delay > 0) await wait(delay);
    if (slot % fps === 0) {
      const current = await status();
      const seconds = frames / fps;
      if (!alert && current.stable && current.risk.state === 'SHORT_EXCESS' && sameQuantity(current.risk.netBtc, imbalanceQty.neg())) {
        alert = { seconds, data: point(current.snapshot, current.risk) };
        console.log('CAPTURED: controlled imbalance from fresh Bybit Demo account data.');
      }
      if (alert && current.preview && current.preview.id !== preview?.id) {
        preview = { id: current.preview.id, seconds };
        console.log('CAPTURED: server-side reduce-only preview.');
      }
      const execution = current.execution;
      if (execution && execution.id !== initial.execution?.id && alert) {
        executionStarted ??= seconds;
        if (execution.state === 'VERIFIED' && restored === null) {
          assert.ok(sameQuantity(execution.ticket.qty, imbalanceQty));
          assert.ok(sameQuantity(execution.filledQty, imbalanceQty));
          assert.equal(execution.afterRisk.netBtc, '0');
          assert.ok(execution.orderId && execution.fills.length);
          restored = seconds;
          receipt = execution;
          console.log('CAPTURED: verified Bybit Demo order fills and fresh hedge restoration.');
        }
        if (['UNKNOWN_OUTCOME', 'REJECTED', 'CANCELLED', 'RESIDUAL_EXPOSURE'].includes(execution.state)) {
          throw new Error('The live repair ended as ' + execution.state + '. Preserve the PLUMB ledger for reconciliation.');
        }
      }
      const next = restored !== null ? 'BYBIT DEMO · Verified fill and fresh account state show zero residual exposure.'
        : executionStarted !== null ? 'BYBIT DEMO · Approved reduce-only order. Checking exchange fill and account.'
        : preview ? 'BYBIT DEMO · Review the exact BTC quantity. Cancel is selected by default.'
        : alert ? 'BYBIT DEMO · A separate spot sale broke the hedge. PLUMB detected net short exposure.'
        : 'BYBIT DEMO · BTC spot and BTCUSDT short start at equal quantities.';
      if (next !== caption) {
        caption = next;
        await evaluate(`document.getElementById('live-caption').textContent = ${JSON.stringify(caption)}; true`);
      }
      if (restored !== null && seconds >= restored + 5) {
        await evaluate("document.getElementById('fill-details').open = true; window.scrollTo(0, 270); true");
      }
      if (restored !== null && seconds >= restored + 14) break;
    }
    const frame = (await framebuffer()).toString('base64');
    await evaluate(`(() => { const image = document.getElementById('live-frame'); const src = 'data:image/png;base64,${frame}';
      if (image.src === src) return true; image.src = src; return image.decode().then(() => true); })()`);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80, fromSurface: true });
    if (!encoder.stdin.write(Buffer.from(shot.data, 'base64'))) await once(encoder.stdin, 'drain');
    frames++;
  }
  encoder.stdin.end();
  assert.equal((await encoded)[0], 0);
  encoder = null;
  assert.ok(alert && receipt && restored !== null && executionStarted !== null, 'Live demonstration did not reach VERIFIED.');
  const corroboration = await independentlyVerify(started, receipt);
  const total = frames / fps;
  const ranges = [[0, 7], [alert.seconds - 3, alert.seconds + 10],
    [(preview?.seconds ?? executionStarted) - 4, restored + 14]]
    .map(([a, b]) => [Math.max(0, a), Math.min(total, b)]).sort((a, b) => a[0] - b[0]);
  const cuts = [];
  for (const [first, last] of ranges) {
    const prior = cuts.at(-1);
    if (prior && first <= prior[1]) prior[1] = Math.max(prior[1], last);
    else cuts.push([first, last]);
  }
  assert.ok(cuts.reduce((sum, [a, b]) => sum + b - a, 0) <= 180, 'Live demo must be under three minutes.');
  const filters = cuts.map(([a, b], i) => `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS[v${i}]`);
  filters.push(cuts.map((_, i) => `[v${i}]`).join('') + `concat=n=${cuts.length}:v=1:a=0,fps=25[video]`);
  const evidence = {
    mode: 'BYBIT DEMO', startedAt: new Date(started).toISOString(), simulator: 'Even Hub 0.9.5',
    baseline: point(initial.snapshot, initial.risk), imbalance: alert.data,
    correctiveOrder: { linkId: receipt.linkId, orderId: receipt.orderId, orderStatus: receipt.exchangeStatus,
      submittedAt: new Date(receipt.startedAt).toISOString(), requestedBtc: receipt.ticket.qty, filledBtc: receipt.filledQty,
      fills: receipt.fills, state: receipt.state, after: point(receipt.after, receipt.afterRisk) },
    ...corroboration,
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(join(dirname(output), 'bybit-run.json'), JSON.stringify(evidence, null, 2) + '\n');
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', raw, '-filter_complex', filters.join(';'), '-map', '[video]',
    ...codec, '-movflags', '+faststart', '-y', output]);
  retainCapture = false;
  console.log('Saved verified Bybit Demo recording and independently corroborated exchange evidence.');
} finally {
  encoder?.kill('SIGTERM');
  await browser?.close();
  if (retainCapture) console.error('Raw simulator recording preserved at ' + join(directory, 'capture.mp4'));
  else await rm(directory, { recursive: true, force: true });
}
