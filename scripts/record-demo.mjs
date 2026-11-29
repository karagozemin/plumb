import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';

const origin = new URL(process.env.PLUMB_URL ?? 'http://127.0.0.1:5173').origin;
const port = Number(process.env.EVEN_AUTOMATION_PORT ?? 9902);
const simulator = 'http://127.0.0.1:' + port;
const destination = resolve(process.argv[2] ?? 'docs/evidence/plumb-demo.mp4');
const directory = await mkdtemp(join(tmpdir(), 'plumb-record-'));
const fps = 5;
const segments = [
  ['01 / Observe', 'Price can stand still while exposure changes.', 'Nothing moved. Your risk did. PLUMB watches the relationship between two positions. Here, point one Bitcoin of spot offsets a one-way Bitcoin perpetual short. The glasses show a quiet, fully matched hedge.'],
  ['02 / Detect', '−4,000 USDT net short at the same reference price.', 'In Paper Demo, I reduce the spot leg to point zero six Bitcoin. The price stays the same. PLUMB detects four thousand U S D T of net short exposure and shows that only sixty percent is matched.'],
  ['03 / Understand', 'The lens identifies the changed leg.', 'Tap to see both positions and the observed change. The spot balance fell. The short stayed at point one Bitcoin.'],
  ['04 / Preview', 'The exact repair is a 0.040 BTC reduce-only buy.', 'The preview sizes a reduce-only buy of point zero four Bitcoin. Reducing the existing short would bring the estimated net exposure to zero.'],
  ['05 / Cancel', 'Tap with Cancel selected. The short stays unchanged.', 'Approval always opens with Cancel selected. A tap cancels. The companion still shows the original short and no execution receipt.'],
  ['06 / Approve', 'A swipe selects Confirm. A tap submits once.', 'I open a fresh preview, swipe to Confirm, then tap. The user approves a specific quantity on the lens.'],
  ['07 / Verify', 'A paper fill and a fresh account read agree.', 'PLUMB checks the paper execution record and re-reads the account. It only reports Hedge Restored when the quantities agree with the fill. Both legs now measure point zero six Bitcoin, and net exposure is zero.'],
  ['08 / Evidence', 'Paper Demo · official Even Hub simulator · Exchanges & Stocks', 'The receipt shows the approved quantity, the paper fill, and the refreshed account. Paper Demo needs no key. PLUMB is built for active hedge monitoring on Even G two.'],
];

function run(binary, args) {
  const result = spawnSync(binary, args, { encoding: 'utf8', maxBuffer: 4_000_000 });
  assert.equal(result.error, undefined, binary + ' is required to record the demo.');
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function call(base, path, body, token) {
  const result = await fetch(base + path, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(6_000),
    headers: { ...(body ? { Origin: base, 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(result.ok, path + ' HTTP ' + result.status);
  return result;
}

const input = async action => {
  await call(simulator, '/api/input', { action });
  await wait(240);
};
const tap = () => input('click');
const voice = process.env.PLUMB_VOICE ?? 'Samantha';
let browser;
let sim;
let encoder;
try {
  await mkdir(dirname(destination), { recursive: true });
  const clips = segments.map((segment, index) => {
    const file = join(directory, 'voice-' + index + '.aiff');
    run('say', ['-v', voice, '-r', '178', '-o', file, segment[2]]);
    const duration = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]));
    assert.ok(duration > 0);
    return { file, frames: Math.ceil((duration + 1.45) * fps), title: segment[0], caption: segment[1] };
  });

  const { id } = await (await call(origin, '/api/paper/session', {})).json();
  const target = new URL(origin);
  target.hash = new URLSearchParams({ paper: id }).toString();
  sim = spawn(resolve('node_modules/.bin/evenhub-simulator'), ['--no-aid', '--automation-port', String(port), target.href],
    { detached: true, stdio: 'ignore' });
  browser = await openBrowser();
  const { evaluate, send } = browser;
  await browser.resize(1440, 1050);
  // Recording-only overlays show the official framebuffer and captions in the real companion.
  await send('Page.setBypassCSP', { enabled: true });
  await send('Page.navigate', { url: target.href });

  async function until(check, label, deadline = 12_000) {
    const end = Date.now() + deadline;
    do {
      if (await check().catch(() => false)) return;
      await wait(120);
    } while (Date.now() < end);
    assert.fail(label + ' did not become ready.');
  }
  const screen = code => until(() => evaluate(`document.querySelector('#lens')?.dataset.screen === ${JSON.stringify(code)}`), code);
  await until(async () => {
    const { entries } = await (await call(simulator, '/api/console')).json();
    return entries.some(entry => entry.message === '[plumb] Even Hub display ready');
  }, 'Even Hub simulator', 20_000);
  await screen('monitor');
  await evaluate(`(() => {
    const css = document.createElement('style');
    css.textContent = '#lens{position:relative}#proof-frame{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#101810}#lens-section-title{display:none}#bridge{display:none}.lens-section .section-head::after{content:"OFFICIAL EVEN HUB SIMULATOR";font:700 10px ui-monospace,monospace;color:#425234}#proof-caption{position:fixed;z-index:10;bottom:18px;left:50%;transform:translateX(-50%);width:1166px;background:#202820;color:#fbfaf5;border-bottom:3px solid #c8d685;padding:15px 21px;display:flex;align-items:center;gap:24px;font:600 19px system-ui,sans-serif;box-shadow:0 6px 28px #1d211a30}#proof-caption strong{flex:0 0 179px;color:#dce8a4;font:700 13px ui-monospace,monospace;text-transform:uppercase;letter-spacing:.06em}';
    document.head.append(css);
    const img = document.createElement('img');
    img.id = 'proof-frame';
    img.alt = 'Official Even Hub simulator framebuffer';
    document.getElementById('lens').append(img);
    const caption = document.createElement('aside');
    caption.id = 'proof-caption';
    caption.append(document.createElement('strong'), document.createElement('span'));
    document.body.append(caption);
    return true;
  })()`);

  const video = join(directory, 'screen.mp4');
  encoder = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg',
    '-i', 'pipe:0', '-vf', 'fps=25', '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-threads', '2',
    '-pix_fmt', 'yuv420p', '-y', video,
  ], { stdio: ['pipe', 'ignore', 'inherit'] });

  async function capture(clip, transition) {
    await evaluate(`document.querySelector('#proof-caption strong').textContent = ${JSON.stringify(clip.title)};
      document.querySelector('#proof-caption span').textContent = ${JSON.stringify(clip.caption)}; true`);
    const start = performance.now();
    for (let i = 0; i < clip.frames; i++) {
      const pause = start + i * 1000 / fps - performance.now();
      if (pause > 0) await wait(pause);
      if (i === transition?.atFrame) await transition.action();
      const data = Buffer.from(await (await call(simulator, '/api/screenshot/glasses')).arrayBuffer()).toString('base64');
      await evaluate(`(() => { const frame = document.getElementById('proof-frame'); const source = 'data:image/png;base64,${data}';
        if (frame.src === source) return true; frame.src = source; return frame.decode().then(() => true); })()`);
      const image = await send('Page.captureScreenshot', { format: 'jpeg', quality: 79, fromSurface: true });
      if (!encoder.stdin.write(Buffer.from(image.data, 'base64'))) await once(encoder.stdin, 'drain');
    }
    console.log(clip.title + ' recorded');
  }

  await capture(clips[0]);
  await evaluate("document.getElementById('break').click()");
  await capture(clips[1]);
  await screen('alert');
  await tap();
  await capture(clips[2]);
  await tap();
  await capture(clips[3]);
  await tap();
  await capture(clips[4], { atFrame: 4 * fps, action: tap });
  const cancelled = await (await call(origin, '/api/paper/status', undefined, id)).json();
  assert.equal(cancelled.execution, null);
  assert.equal(cancelled.snapshot.shortQty, '0.1');
  await tap();
  await tap();
  await input('up');
  await capture(clips[5]);
  await capture(clips[6], { atFrame: 1 * fps, action: tap });
  const verified = await (await call(origin, '/api/paper/status', undefined, id)).json();
  assert.equal(verified.execution.state, 'VERIFIED');
  assert.equal(verified.execution.afterRisk.netUsdt, '0');
  await tap();
  await evaluate("document.getElementById('fill-details').open = true; window.scrollTo(0, 280)");
  await capture(clips[7]);

  encoder.stdin.end();
  assert.equal((await once(encoder, 'exit'))[0], 0);
  encoder = null;
  let offset = 0;
  const filters = clips.map((clip, index) => {
    const delay = offset + 350;
    offset += clip.frames * 1000 / fps;
    return `[${index + 1}:a]adelay=${delay}:all=1[a${index}]`;
  });
  filters.push(clips.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${clips.length}:normalize=0,apad[aout]`);
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', video, ...clips.flatMap(clip => ['-i', clip.file]),
    '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac',
    '-b:a', '128k', '-shortest', '-movflags', '+faststart', '-y', destination]);
  console.log('Recorded verified simulator and companion in ' + Math.round(offset / 1000) + ' seconds.');
} finally {
  encoder?.kill('SIGTERM');
  if (sim?.pid) {
    try { process.kill(-sim.pid, 'SIGTERM'); } catch { /* Process already exited. */ }
  }
  await browser?.close();
  await rm(directory, { recursive: true, force: true });
}
