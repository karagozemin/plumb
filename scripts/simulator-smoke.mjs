import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const origin = new URL(process.env.PLUMB_URL ?? 'http://127.0.0.1:5173').origin;
const automationPort = Number(process.env.EVEN_AUTOMATION_PORT ?? 9898);
const simulator = 'http://127.0.0.1:' + automationPort;
const output = resolve(process.argv[2] ?? 'docs/evidence');
const packaged = process.env.PLUMB_OFFLINE_URL;
const skipExit = process.env.PLUMB_SKIP_EXIT === '1';
const timeout = AbortSignal.timeout;
let paperId;

async function call(base, path, data, access) {
  const result = await fetch(base + path, {
    method: data ? 'POST' : 'GET', signal: timeout(8_000),
    headers: { ...(data ? { 'Content-Type': 'application/json', Origin: base } : {}),
      ...(access ? { Authorization: 'Bearer ' + access } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.ok(result.ok, path + ' HTTP ' + result.status);
  return result;
}

async function readStatus() {
  return (await call(origin, '/api/paper/status', undefined, paperId)).json();
}

function run(executable, args, input) {
  const job = spawnSync(executable, args, { input, maxBuffer: 5_000_000 });
  assert.equal(job.error, undefined, `${executable} is required for framebuffer verification.`);
  assert.equal(job.status, 0, job.stderr.toString());
  return job.stdout;
}

async function frame() {
  const image = Buffer.from(await (await call(simulator, '/api/screenshot/glasses')).arrayBuffer());
  assert.equal(image.readUInt32BE(16), 576);
  assert.equal(image.readUInt32BE(20), 288);
  return image;
}

async function saveFrame(name, raw) {
  const composited = run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-threads', '1', '-f', 'image2pipe', '-i', 'pipe:0',
    '-f', 'lavfi', '-i', 'color=c=0x121a12:s=576x288',
    '-filter_complex_threads', '1', '-filter_complex', '[1:v][0:v]overlay=shortest=1,format=rgb24',
    '-frames:v', '1', '-threads', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
  ], raw);
  await writeFile(join(output, name + '.png'), composited);
}

async function expectFrame(name, expression, ms = 6_000) {
  const until = Date.now() + ms;
  let contents = '';
  do {
    const image = await frame();
    contents = run('tesseract', ['stdin', 'stdout', '--psm', '6'], image).toString();
    if (expression.test(contents)) {
      await saveFrame(name, image);
      console.log(name + ' ✓');
      return image;
    }
    await wait(130);
  } while (Date.now() < until);
  assert.fail(name + ' did not render. Framebuffer OCR: ' + JSON.stringify(contents));
}

const tap = () => input('click');
async function input(action) {
  await call(simulator, '/api/input', { action });
  await wait(170);
}

await mkdir(output, { recursive: true });
const target = new URL(packaged ?? origin);
if (!packaged) {
  paperId = (await (await call(origin, '/api/paper/session', {})).json()).id;
  target.hash = new URLSearchParams({ paper: paperId }).toString();
}
const binary = resolve('node_modules/.bin/evenhub-simulator');
const processGroup = spawn(binary, ['--no-aid', '--automation-port', String(automationPort), target.href],
  { detached: true, stdio: 'ignore' });

try {
  let ready = false;
  const beforeReady = Date.now();
  while (!ready && Date.now() - beforeReady < 20_000) {
    try {
      const logs = await (await call(simulator, '/api/console')).json();
      ready = logs.entries.some(entry => entry.message === '[plumb] Even Hub display ready');
    } catch { /* The simulator may be starting. */ }
    if (!ready) await wait(180);
  }
  assert.ok(ready, 'Official SDK did not create its page.');
  await expectFrame('g2-monitor', /100% MATCHED/);
  await wait(Math.max(0, 4_100 - (Date.now() - beforeReady)));
  await input('down');
  await expectFrame('g2-scenario', /BREAK SPOT LEG/);
  const breakStarted = performance.now();
  await tap();
  await expectFrame('g2-alert', /HEDGE BROKEN[\s\S]*4,000 USDT[\s\S]*60% MATCHED/);
  const detectionMs = Math.round(performance.now() - breakStarted);
  if (paperId) {
    const changed = await readStatus();
    assert.equal(changed.incident, 'Spot balance decreased');
    assert.equal(changed.risk.netUsdt, '-4000');
    assert.equal(changed.snapshot.refPrice, '100000');
  }
  await tap();
  await expectFrame('g2-detail', /SPOT \+0[.,]060.*SHORT -0[.,]100/);
  await tap();
  await expectFrame('g2-preview', /REDUCE SHORT[\s\S]*Buy 0[.,]040 B[TI]C/);
  await tap();
  await expectFrame('g2-cancel', />?\s*CANCEL[\s\S]*Approval expires/);
  await tap();
  await expectFrame('g2-cancel-return', /NET SHORT[\s\S]*SPOT \+0[.,]060/);
  if (paperId) {
    const afterCancel = await readStatus();
    assert.equal(afterCancel.execution, null);
    assert.equal(afterCancel.preview, null);
    assert.equal(afterCancel.snapshot.shortQty, '0.1');
  }
  await tap();
  await expectFrame('g2-preview', /REDUCE SHORT[\s\S]*Buy 0[.,]040 B[TI]C/);
  await tap();
  await expectFrame('g2-cancel', />?\s*CANCEL[\s\S]*Approval expires/);
  await input('up');
  await expectFrame('g2-armed', /CONFIRM REPAIR[\s\S]*Buy 0[.,]040 B[TI]C/);
  const confirmed = performance.now();
  await tap();
  await expectFrame('g2-restored', /HEDGE RESTORED[\s\S]*100% QUANTITY MATCH[\s\S]*0[.,]040 B[TI]C fill verified/i);
  const recoveryMs = Math.round(performance.now() - confirmed);
  await tap();
  await expectFrame('g2-receipt', /VERIFIED RECEIPT[\s\S]*0[.,]040.*0[.,]040 B[TI]C filled/i);
  if (paperId) {
    const status = await readStatus();
    const receipt = status.execution;
    assert.equal(receipt.state, 'VERIFIED');
    assert.equal(receipt.ticket.mode, 'paper');
    assert.equal(receipt.fills.length, 1);
    assert.equal(receipt.filledQty, '0.04');
    assert.equal(receipt.after.spotQty, '0.06');
    assert.equal(receipt.after.shortQty, '0.06');
    assert.equal(receipt.afterRisk.netUsdt, '0');
    const sanitized = {
      simulator: 'Even Hub 0.9.5',
      timings: { gestureToAlertFrameMs: detectionMs, approvalToRestoredFrameMs: recoveryMs,
        measurement: 'One local simulator run, including input delay, polling, framebuffer capture and OCR.' },
      cancel: { submitted: false, shortAfterBtc: '0.1' },
      mode: 'PAPER DEMO',
      source: 'Controlled paper spot reduction',
      receipt: {
        at: new Date(receipt.startedAt).toISOString(), clientOrder: receipt.linkId, order: receipt.orderId,
        venueStatus: receipt.exchangeStatus, state: receipt.state,
        approvedBtc: receipt.ticket.qty, filledBtc: receipt.filledQty, fills: receipt.fills,
        before: { spot: receipt.ticket.before.spotQty, short: receipt.ticket.before.shortQty,
          netUsdt: receipt.ticket.beforeRisk.netUsdt, refPrice: receipt.ticket.before.refPrice },
        after: { spot: receipt.after.spotQty, short: receipt.after.shortQty, netUsdt: receipt.afterRisk.netUsdt,
          matchPct: receipt.afterRisk.matchedPct, observedAt: new Date(receipt.after.observedAt).toISOString() },
      },
    };
    await writeFile(join(output, 'paper-run.json'), JSON.stringify(sanitized, null, 2) + '\n');
  }
  if (!skipExit) {
    await input('double_click');
    const root = await expectFrame('g2-monitor', /100% MATCHED/);
    await input('double_click');
    const exit = await frame();
    assert.notDeepEqual(root, exit, 'Root double-tap did not open the system exit dialog.');
  }
  console.log(`Measured gesture to alert ${detectionMs} ms and approval to verified frame ${recoveryMs} ms.`);
} finally {
  if (processGroup.pid) {
    try { process.kill(-processGroup.pid, 'SIGTERM'); } catch { /* Process already closed. */ }
  }
}
