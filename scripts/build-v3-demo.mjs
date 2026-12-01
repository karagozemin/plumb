import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { openBrowser } from './browser.mjs';

const root = resolve('.');
const preview = process.argv.includes('--preview');
const release = resolve(process.argv.slice(2).find(arg => arg !== '--preview') ?? '.plumb/release');
const sources = join(release, 'sources');
const work = join(release, preview ? 'preview-work' : 'work');
const target = join(release, preview ? 'plumb-v3-preview-voice-pending.mp4' : 'plumb-v3-demo.mp4');
const duration = 175;
const fps = 30;
await mkdir(work, { recursive: true });

function run(binary, args, options = {}) {
  const result = spawnSync(binary, args, { encoding: 'utf8', maxBuffer: 20_000_000, ...options });
  assert.equal(result.error, undefined, `${binary} is required.`);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return (result.stdout || '').trim();
}

async function requireFile(path) {
  const value = await readFile(path);
  assert.ok(value.length, `${path} is missing or empty.`);
  return value;
}

for (const file of ['paper-master.mp4', 'okx-radar.png', 'okx-risk.png', 'portfolio-ranking.png', 'cross-exchange.png',
  'ambiguous-response.png', 'main-ci.png', 'okx-v2-record.png', 'radar-btc.png', 'radar-sol.png', 'radar-detail.png',
  'book-aware-quote.png', 'repair-alternatives.png', 'browser-reconciliation.png']) {
  await requireFile(join(sources, file));
}
let voice;
if (!preview) {
  voice = JSON.parse(await readFile(join(release, 'voice-evidence.json'), 'utf8'));
  assert.deepEqual(voice.commands.map(command => command.intent), ['BIGGEST_RISK', 'FUNDING_COSTS']);
  assert.equal(voice.provider, 'whisper.cpp/local');
  assert.equal(voice.exchangeWritePerformed, false);
  assert.equal(voice.authorizationCreated, false);
  for (const [index, command] of voice.commands.entries()) {
    const clip = await requireFile(join(release, `voice-command-${index + 1}.wav`));
    assert.equal(createHash('sha256').update(clip).digest('hex'), command.audioSha256, 'Voice clip does not match verified evidence.');
  }
}

function escape(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
async function dataImage(path) {
  const mime = extname(path).toLowerCase() === '.jpg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${(await readFile(path)).toString('base64')}`;
}
const emblem = await dataImage(join(root, 'public/plumb-emblem.png'));
const browser = await openBrowser();
const { send, resize, evaluate } = browser;

async function render(name, content, options = {}) {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const transparent = options.transparent ?? false;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}
    body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",Arial,sans-serif;background:${transparent ? 'transparent' : '#0b130f'};color:#f7f5ed}
    .frame{position:relative;width:100%;height:100%;overflow:hidden;background:#0b130f}
    .source{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:var(--position,center);filter:brightness(.72) saturate(.9)}
    .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(5,12,9,.96) 0%,rgba(5,12,9,.76) 35%,rgba(5,12,9,.12) 70%),linear-gradient(0deg,rgba(5,12,9,.82),transparent 44%)}
    .brand{position:absolute;top:42px;left:54px;display:flex;align-items:center;gap:14px;font-weight:800;font-size:24px;letter-spacing:-.03em}
    .brand img{width:42px;height:42px;border-radius:9px}.label{display:inline-flex;padding:9px 13px;border:1px solid #819267;background:#101b14;color:#d8e99f;font:700 14px "SF Mono",monospace;letter-spacing:.08em;text-transform:uppercase}
    .copy{position:absolute;left:58px;top:182px;width:510px}.copy h1{margin:20px 0 16px;font-size:70px;line-height:.98;letter-spacing:-.065em}.copy p{font-size:25px;line-height:1.38;color:#d8ddd5;max-width:480px}
    .evidence{position:absolute;top:120px;right:54px;width:1260px;height:755px;display:grid;place-items:center;overflow:hidden;background:#111b15;border:1px solid #516050;border-radius:12px}.evidence img{display:block;width:100%;height:100%;object-fit:contain}.evidence.glasses{margin-top:60px;height:630px;background:#131c13}.evidence.glasses img{image-rendering:pixelated}
    .facts{display:grid;gap:10px;margin-top:26px}.fact{border-left:3px solid #c9db83;padding:4px 0 4px 16px;font:650 19px/1.35 "SF Mono",monospace;color:#f4f7e9}
    .foot{position:absolute;bottom:34px;left:58px;right:58px;display:flex;justify-content:space-between;color:#aeb9ae;font:650 14px "SF Mono",monospace;letter-spacing:.07em;text-transform:uppercase}
    .voice-card{position:absolute;left:76px;top:164px;width:760px;padding:34px 38px;background:rgba(13,25,18,.94);border:1px solid #718060;box-shadow:0 28px 80px #0008}
    .voice-card h1{font-size:48px;line-height:1.02;margin:18px 0 24px;letter-spacing:-.045em}.voice-card .heard{font:700 24px/1.4 "SF Mono",monospace;color:#dbea9f}.voice-card .intent{margin-top:22px;color:#ff8a5d;font:700 15px "SF Mono",monospace;letter-spacing:.08em}.voice-card .response{margin-top:12px;font-size:23px;line-height:1.4}.wave{height:46px;display:flex;align-items:center;gap:5px;margin-top:24px}.wave i{display:block;width:7px;background:#c7dc78;border-radius:4px;height:var(--h)}
    .subtitle{height:100%;display:flex;align-items:center;justify-content:center;padding:14px 80px}.subtitle span{display:inline-block;max-width:1640px;padding:10px 22px 12px;background:rgba(5,11,8,.88);border:1px solid rgba(215,231,172,.32);border-radius:6px;color:#fff;font:650 32px/1.25 -apple-system,BlinkMacSystemFont,Arial,sans-serif;text-align:center;text-shadow:0 2px 2px #000}
    .thumb{position:relative;width:100%;height:100%;overflow:hidden;background:#0b130f}.thumb .source{filter:brightness(.5) saturate(.8)}.thumb .shade{background:linear-gradient(90deg,rgba(3,10,7,.96),rgba(3,10,7,.38) 67%,rgba(3,10,7,.15))}.thumb h1{position:absolute;left:74px;top:240px;width:880px;margin:0;font-size:104px;line-height:.88;letter-spacing:-.07em}.thumb h1 em{font-family:Georgia,serif;font-weight:400;color:#c9d69a}.thumb .meta{position:absolute;left:78px;top:610px;font:700 22px "SF Mono",monospace;color:#dbe8ab;letter-spacing:.08em}.thumb .badge{position:absolute;right:74px;bottom:62px;padding:14px 18px;background:#d7e89b;color:#102014;font:800 18px "SF Mono",monospace}
  </style></head><body>${content}</body></html>`;
  await resize(width, height);
  if (transparent) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  else await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 11, g: 19, b: 15, a: 1 } });
  await evaluate(`(async () => { document.open(); document.write(${JSON.stringify(html)}); document.close();
    await Promise.all([...document.images].map(img => img.decode())); await document.fonts.ready;
    await new Promise(requestAnimationFrame); return true; })()`);
  const result = await send('Page.captureScreenshot', { format: 'png', fromSurface: true,
    clip: { x: 0, y: 0, width, height, scale: 1 }, captureBeyondViewport: false });
  const output = join(work, name + '.png');
  await writeFile(output, Buffer.from(result.data, 'base64'));
  return output;
}

function fullSlide(image, label, title, summary, facts = [], foot = '', glasses = false) {
  return `<main class="frame"><div class="evidence${glasses ? ' glasses' : ''}"><img src="${image}"></div>
    <div class="brand"><img src="${emblem}">PLUMB</div><section class="copy"><span class="label">${escape(label)}</span>
    <h1>${escape(title)}</h1><p>${escape(summary)}</p><div class="facts">${facts.map(fact => `<div class="fact">${escape(fact)}</div>`).join('')}</div></section>
    <footer class="foot"><span>${escape(foot)}</span><span>PLUMB 3.0 · SUBSEQUENT DEVELOPMENT DEMO</span></footer></main>`;
}

function sourceImage(file, crop) {
  const output = join(work, file);
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', join(sources, file), '-vf', crop,
    '-frames:v', '1', '-y', output]);
  return output;
}

const image = {};
for (const [key, file] of Object.entries({ portfolio: sourceImage('portfolio-ranking.png', 'crop=766:323:197:750'),
  cross: sourceImage('cross-exchange.png', 'crop=792:690:955:55'), okxRadar: sourceImage('okx-radar.png', 'crop=830:415:197:276'),
  okxRisk: sourceImage('okx-risk.png', 'crop=830:320:197:464'), ci: join(sources, 'main-ci.png'),
  ambiguous: join(sources, 'ambiguous-response.png'), okxRecord: join(sources, 'okx-v2-record.png'),
  lensBtc: join(sources, 'radar-btc.png'), lensEth: join(sources, 'radar-sol.png'), lensDetail: join(sources, 'radar-detail.png'),
  bookQuote: join(sources, 'book-aware-quote.png'), alternatives: join(sources, 'repair-alternatives.png'),
  pending: join(sources, 'browser-reconciliation.png'),
  restored: join(root, 'docs/evidence/v3-rc-browser/hosted-restored.png'),
  alert: join(root, 'docs/evidence/v3-rc-browser/hosted-alert.png') })) image[key] = await dataImage(file);

await render('scene-risk-radar', fullSlide(image.portfolio, 'PAPER JUDGE MODE', 'Risk, ranked.',
  'BTC, ETH and SOL appear together with their signed exposure and hedge status.',
  [], 'Actual running V3 interface'));
for (const [name, picture, title, note] of [
  ['radar-btc', image.lensBtc, 'Bitcoin leads.', 'The Paper portfolio ranks the larger absolute exposure first.'],
  ['radar-eth', image.lensEth, 'Swipe to ETH.', 'A swipe cycles through the ranked relationships.'],
  ['radar-detail', image.lensDetail, 'Tap to inspect.', 'See both hedge legs and the directional stress estimate.'],
]) await render(name, fullSlide(picture, 'PAPER · OFFICIAL EVEN HUB SIMULATOR', title, note, [], 'Actual simulator framebuffer', true));
await render('scene-cross-venue', fullSlide(image.cross, 'PAPER · CROSS-VENUE MODEL', 'One hedge. Independent venues.',
  'Every leg owns a venue, account, instrument and timestamp. Cross-exchange observations must agree before PLUMB can reason about the relationship.',
  ['Bybit +0.996 ETH ↔ OKX −1 ETH', '900 ms timestamp skew accepted', '−0.004 ETH aggregate exposure'], 'Deterministic Paper scenario'));
await render('scene-alternatives', fullSlide(image.alternatives, 'PAPER JUDGE MODE · REPAIR COMPARISON', 'Check which repairs are possible.',
  'The eligible route has the permission and inventory it needs. The other route is blocked.', [], 'Separate Paper scenario'));
await render('scene-book-quote', fullSlide(image.bookQuote, 'PAPER MODE · ORDER-BOOK PREVIEW', 'Read the terms before approving.',
  'The quote includes the prices available at current depth, estimated fee, slippage and expected residual exposure.', [], 'Separate Paper quote · no order submitted'));
await render('scene-pending', fullSlide(image.pending, 'PAPER MODE · COMPANION REPLAY', 'Accepted. Verification pending.',
  'PLUMB checks the fill and refreshes both hedge legs.', [], 'Separate browser replay of the Paper workflow'));
await render('scene-okx-radar', fullSlide(image.okxRadar, 'AUTHENTICATED OKX DEMO · READ ONLY', '100% matched is a beginning.',
  'Fresh signed account quantities show 0.996 ETH spot and 0.996 ETH short. No exchange write is enabled.',
  ['Net exposure 0 ETH', 'Quantity match 100%'], 'Time-varying signed observation'));
await render('scene-okx-risk', fullSlide(image.okxRisk, 'AUTHENTICATED OKX DEMO · READ ONLY', 'Carry and margin stay visible.',
  'PLUMB separates current funding, basis, liquidation context and directional stress instead of compressing them into one score.',
  ['Spot / perpetual basis', 'Current funding and short-leg estimate', 'Venue-provided CROSS liquidation distance'], 'No write performed'));
await render('scene-okx-record', fullSlide(image.okxRecord, 'ARCHIVED VERIFIED EXCHANGE EVIDENCE · V2.0', 'OKX Demo. Independently reconciled.',
  'The public record preserves the approved quantity, exchange order, unique fill and refreshed account quantities.',
  ['Order 4143910065639419905', '0.004 ETH reduce-only IOC · 1660.87 USDT', 'Final spot 0.996 · short 0.996 ETH'], 'Historical Demo execution · simulated funds'));
await render('scene-ci', fullSlide(image.ci, 'SOFTWARE EVIDENCE · MAIN', 'The release candidate verifies cleanly.',
  'The public workflow rebuilt and tested merge commit 0940757 before this film was assembled.',
  ['112 behavioral tests', 'Production, hosted and Even Hub packages', 'Paper-only hosted artifact scan'], 'GitHub Actions run 46546628789'));
await render('scene-ambiguous', fullSlide(image.ambiguous, 'PAPER JUDGE MODE · FAILURE RECOVERY', 'An uncertain outcome locks execution.',
  'A durable client identity survives connection loss. PLUMB reconciles order, fills and account state without a blind duplicate submission.',
  ['Partial fills retain residual exposure', 'Ten credential-free scenarios', 'Eleven-entry SHA-256 audit chain verified'], 'Deterministic failure scenario'));

await render('scene-voice-listen', fullSlide(image.okxRadar, 'MACBOOK AIR MICROPHONE · LOCAL WHISPER',
  preview ? 'Voice recording pending.' : 'Ask PLUMB.', preview ? 'Private editing preview.' : 'Listen to the operator’s original recording.',
  [], preview ? 'Voice segment reserved' : 'Authenticated OKX Demo · read only'));
for (const [index, command] of (voice?.commands ?? []).entries()) {
  await render(`scene-voice-${index + 1}`, `<main class="frame"><img class="source" src="${image.okxRadar}"><div class="shade"></div>
    <div class="brand"><img src="${emblem}">PLUMB</div><section class="voice-card"><span class="label">MACBOOK AIR MICROPHONE · whisper.cpp/local</span>
    <h1>“${escape(command.transcript)}”</h1><div class="intent">RECOGNIZED INTENT · ${escape(command.intent)}</div>
    <div class="response">${escape(command.applicationResponse)}</div></section><footer class="foot"><span>Actual local transcription and PLUMB response</span><span>Voice inspection · read only</span></footer></main>`);
}

await render('scene-close', `<main class="frame"><img class="source" src="${image.restored}"><div class="shade"></div><div class="brand"><img src="${emblem}">PLUMB</div>
  <section class="copy"><span class="label">WEARABLE RISK INTELLIGENCE</span><h1>Nothing moved.<br>Your risk did.</h1>
  <p>Designed for Even Realities G2.</p><div class="facts"><div class="fact">PAPER DEMO · plumb-g2.vercel.app</div><div class="fact">V3 SOURCE · github.com/karagozemin/plumb</div></div></section>
  <footer class="foot"><span>SOURCE ON MAIN · V3.0.0 NOT PUBLISHED</span><span>PHYSICAL G2 HARDWARE · NOT TESTED</span></footer></main>`);
await render('thumbnail', `<main class="thumb"><img class="source" src="${image.alert}"><div class="shade"></div><div class="brand"><img src="${emblem}">PLUMB 3.0</div>
  <h1>Nothing moved.<br><em>Your risk did.</em></h1><div class="meta">WEARABLE RISK INTELLIGENCE · EVEN REALITIES G2</div><div class="badge">PRODUCT DEMO · 2:55</div></main>`);
await copyFile(join(work, 'thumbnail.png'), join(release, 'plumb-v3-demo-thumbnail.png'));
const openingLabel = await render('opening-label', `<div style="margin:98px 18px 0 34px"><img src="${emblem}" width="49" height="49" style="border-radius:10px"><p style="margin:40px 0 12px;color:#d8e99f;font:700 15px monospace">PAPER MODE</p><p style="margin:0;font-size:42px;font-weight:820;line-height:1.01;letter-spacing:-.05em">Nothing moved.<br>Your risk did.</p></div>`,
  { width: 294, height: 840, transparent: true });
const archiveLabel = await render('archive-label', '<div style="float:right;margin:13px 38px;background:#102015;color:#e9f5d0;padding:13px 20px;font:700 21px monospace">ARCHIVED EXCHANGE EVIDENCE · BYBIT DEMO V1.1</div>',
  { width: 1920, height: 80, transparent: true });
const simulatorLabel = await render('simulator-label', `<div style="margin:140px 18px 0 34px"><img src="${emblem}" width="49" height="49" style="border-radius:10px"><p style="margin:36px 0 12px;color:#d8e99f;font:700 15px monospace">PAPER MODE</p><p style="margin:0;font-size:34px;font-weight:760;line-height:1.06;letter-spacing:-.04em">Official Even Hub Simulator</p><p style="margin-top:17px;color:#cdd8c7;font-size:21px">Deliberate confirmation</p></div>`,
  { width: 294, height: 840, transparent: true });

const segments = [];
function encodeStill(input, seconds, output) {
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-loop', '1', '-framerate', String(fps), '-i', input, '-t', String(seconds),
    '-vf', `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0b130f,fps=${fps},format=yuv420p`,
    '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-y', output]);
}
function encodeCut(input, start, seconds, output, options) {
  const { speed = 1, zoom = false, label } = options;
  const view = zoom ? 'crop=582:414:786:256,scale=1164:828,pad=1920:1080:439:57:color=0x0b130f' :
    'crop=1320:950:52:0,pad=1920:1080:300:10:color=0x0b130f';
  const filters = `${view},setsar=1,setpts=PTS/${speed},fps=${fps},tpad=stop_mode=clone:stop_duration=1,format=yuv420p`;
  const composition = label ? ['-i', label, '-filter_complex', `[0:v]${filters}[footage];[footage][1:v]overlay=0:0`] : ['-vf', filters];
  run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', String(start), '-i', input, ...composition, '-t', String(seconds),
    '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-y', output]);
}
function addStill(name, seconds) {
  const output = join(work, `segment-${String(segments.length).padStart(2, '0')}.mp4`);
  encodeStill(join(work, name + '.png'), seconds, output); segments.push(output);
}
function addCut(input, start, seconds, options = {}) {
  const output = join(work, `segment-${String(segments.length).padStart(2, '0')}.mp4`);
  encodeCut(input, start, seconds, output, options); segments.push(output);
}

const paper = join(sources, 'paper-master.mp4');
addCut(paper, 8, 10, { label: openingLabel });
addStill('scene-risk-radar', 4);
addStill('radar-btc', 3);
addStill('radar-eth', 3);
addStill('radar-detail', 4);
addStill('scene-cross-venue', 6);
if (preview) addStill('scene-voice-listen', 25);
else {
  addStill('scene-voice-listen', 9.3);
  addStill('scene-voice-1', 5);
  addStill('scene-voice-listen', 2.8);
  addStill('scene-voice-2', 7.9);
}
addStill('scene-okx-radar', 10);
addStill('scene-okx-risk', 10);
addCut(paper, 14.2, 20);
addStill('scene-alternatives', 4);
addStill('scene-book-quote', 4);
addCut(paper, 40, 14, { speed: 1.6, zoom: true, label: simulatorLabel });
addCut(paper, 62.4, 1.4);
addStill('scene-pending', 2);
addCut(paper, 64.1, 4.6);
const bybit = join(root, 'docs/evidence/plumb-bybit-recap.mp4');
const bybitOutput = join(work, `segment-${String(segments.length).padStart(2, '0')}.mp4`);
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', bybit, '-i', archiveLabel, '-filter_complex',
  `[0:v]scale=1920:1080,setpts=PTS/2.6666667,fps=${fps},format=yuv420p[archive];[archive][1:v]overlay=0:0`,
  '-an', '-t', '12', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-y', bybitOutput]);
segments.push(bybitOutput);
addStill('scene-okx-record', 13);
addStill('scene-ci', 8);
addStill('scene-ambiguous', 7);
addStill('scene-close', 10);

const concat = join(work, 'segments.txt');
await writeFile(concat, segments.map(file => `file '${file.replaceAll("'", "'\\''")}'`).join('\n') + '\n');
const silentVideo = join(work, 'silent-video.mp4');
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat, '-c', 'copy', '-y', silentVideo]);

// Each subtitle follows the measured duration of its own narration clip.
const narration = [
  [0.5, 3.8, "The market hasn't moved. But your risk has."],
  [3.9, 9.7, 'One position change can turn a balanced hedge into directional exposure.'],
  [10.3, 15.8, 'PLUMB brings financial risk intelligence to Even Realities G2.'],
  [15.9, 22.8, 'Swipe through BTC, ETH and SOL hedges. Tap to inspect both legs and the directional stress estimate.'],
  [22.9, 29.6, 'Paper scenarios show how PLUMB models separate venues and accounts, and checks data freshness.'],
  [30.4, 35.7, 'Two questions, spoken into the MacBook Air microphone and transcribed locally.'],
  [49.9, 54.8, 'Voice can inspect risk and prepare a repair. Approval is always manual.'],
  [55.4, 62.0, 'These authenticated OKX Demo positions are fully matched. Carry and margin still matter.'],
  [62.1, 68.4, 'PLUMB shows the spread between spot and perpetual prices, alongside current funding and its estimated payment.'],
  [68.5, 74.7, 'Liquidation distance comes from the exchange. Directional stress measures a different risk.'],
  [75.5, 83.5, 'In Paper Mode, the spot balance falls while the perpetual short and reference price stay fixed.'],
  [84.4, 94.5, 'PLUMB surfaces the resulting short exposure and identifies the changed leg. If the evidence cannot establish a cause, it stays unknown.'],
  [95.3, 102.3, 'Smart Repair checks inventory, market depth, costs and residual exposure before offering a correction.'],
  [102.4, 114.9, 'The proposal expires. Approval opens on Cancel. After cancelling, we review a fresh quote, swipe to Confirm, and tap to submit.'],
  [114.3, 120.3, 'PLUMB reconciles the paper fill and refreshed positions before reporting the hedge restored.'],
  [120.6, 124.8, 'Both legs match again, with zero net exposure.'],
  [126.2, 136.6, 'This archived Bybit Demo repair restored the Bitcoin hedge from sixty to one hundred percent match. It was recorded for version one point one.'],
  [137.3, 149.7, 'In version two, simulator approval preceded a reduce-only OKX Demo fill of 0.004 ETH. An independent account read confirmed 0.996 ETH on each leg.'],
  [150.4, 157.6, 'The main branch passed 112 behavioral tests and the published build checks.'],
  [157.7, 164.7, 'Ten Paper scenarios cover cases like partial fills and uncertain outcomes. The audit trail is hash-linked.'],
  [165.3, 171.3, 'Market alerts tell you when prices change. PLUMB tells you when your risk changes.'],
  [171.4, 174.7, 'Nothing moved. Your risk did.'],
];
const audioInputs = [];
const subtitles = [];
function mediaDuration(file) {
  return Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]));
}
function subtitle(at, end, text) {
  const middle = Math.floor(text.length / 2);
  const spaces = [...text.matchAll(/ /g)].map(match => match.index);
  const split = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  subtitles.push([at, end, text.length > 74 ? text.slice(0, split) + '\n' + text.slice(split + 1) : text]);
}
for (const [index, [at, end, caption]] of narration.entries()) {
  if (preview && [5, 6].includes(index)) continue;
  const file = join(work, `narration-${index}.aiff`);
  const spoken = caption.replaceAll('G2', 'G two').replace(/\b(BTC|ETH|SOL|OKX)\b/g, value => [...value].join(' '));
  let speed = 172;
  run('say', ['-v', 'Samantha', '-r', String(speed), '-o', file, spoken]);
  let length = mediaDuration(file);
  if (length > end - at) {
    speed = Math.ceil(speed * length / (end - at - 0.25));
    run('say', ['-v', 'Samantha', '-r', String(speed), '-o', file, spoken]);
    length = mediaDuration(file);
  }
  assert.ok(length <= end - at, `Narration overrun at ${at} seconds.`);
  audioInputs.push({ file, at, genuine: false });
  subtitle(at, at + length, caption);
}
// Speech bounds were measured in the original, hash-verified recordings.
if (!preview) for (const [index, [at, speechStart, speechEnd]] of [[36, 1.08, 2.93], [44.3, 0.68, 2.54]].entries()) {
  const file = join(release, `voice-command-${index + 1}.wav`);
  const length = mediaDuration(file);
  assert.ok(length > 4 && length <= 5.55, 'Unexpected voice clip duration.');
  audioInputs.push({ file, at, genuine: true });
  subtitle(at + speechStart - 0.1, at + speechEnd + 0.3, voice.commands[index].transcript);
}
subtitles.sort((a, b) => a[0] - b[0]);
const audio = join(work, 'audio.m4a');
const audioFilter = audioInputs.map((entry, index) =>
  `[${index + 1}:a]${entry.genuine ? 'highpass=f=75,loudnorm=I=-18:LRA=7:TP=-2,' : 'volume=0.95,'}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${Math.round(entry.at * 1000)}:all=1[a${index}]`).join(';') + ';' +
  audioInputs.map((_, index) => `[a${index}]`).join('') + `[0:a]amix=inputs=${audioInputs.length + 1}:normalize=0,alimiter=limit=0.95,atrim=duration=${duration}[aout]`;
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-t', String(duration), '-i', 'anullsrc=r=48000:cl=stereo',
  ...audioInputs.flatMap(entry => ['-i', entry.file]), '-filter_complex', audioFilter, '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-y', audio]);
function timestamp(value) {
  const ms = Math.round(value * 1000); const h = Math.floor(ms / 3_600_000); const m = Math.floor(ms % 3_600_000 / 60_000);
  const s = Math.floor(ms % 60_000 / 1000); const rest = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rest).padStart(3, '0')}`;
}
const srt = subtitles.map((entry, index) => `${index + 1}\n${timestamp(entry[0])} --> ${timestamp(entry[1])}\n${entry[2]}\n`).join('\n');
await writeFile(join(preview ? work : release, 'plumb-v3-demo.srt'), srt);

const subtitleImages = [];
for (const [index, entry] of subtitles.entries()) {
  const file = await render(`subtitle-${index}`, `<div class="subtitle"><span>${escape(entry[2]).replaceAll('\n', '<br>')}</span></div>`,
    { width: 1920, height: 150, transparent: true });
  subtitleImages.push(file);
}
const blank = await render('subtitle-blank', '', { width: 1920, height: 150, transparent: true });
await browser.close();

const ffconcatSubtitles = ['ffconcat version 1.0'];
const appendSubtitle = (file, seconds) => {
  if (seconds > 0) ffconcatSubtitles.push(`file '${file}'`, `duration ${seconds.toFixed(6)}`);
};
let cursor = 0;
for (const [index, [start, end]] of subtitles.entries()) {
  appendSubtitle(blank, start - cursor);
  appendSubtitle(subtitleImages[index], end - start);
  cursor = end;
}
appendSubtitle(blank, duration - cursor);
ffconcatSubtitles.push(`file '${blank}'`);
const subtitleTimeline = join(work, 'subtitles.ffconcat');
await writeFile(subtitleTimeline, ffconcatSubtitles.join('\n') + '\n');
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', silentVideo, '-i', audio,
  '-f', 'concat', '-safe', '0', '-i', subtitleTimeline,
  '-filter_complex', '[2:v]format=rgba,fps=30[sub];[0:v][sub]overlay=0:930[v]', '-map', '[v]', '-map', '1:a', '-t', String(duration),
  '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-r', String(fps), '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-y', target]);

const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', target]));
const [picture, sound] = probe.streams;
assert.equal(Number(probe.format.duration), duration);
assert.deepEqual([picture.codec_name, picture.width, picture.height, picture.avg_frame_rate, Number(picture.nb_frames)],
  ['h264', 1920, 1080, '30/1', duration * fps]);
assert.deepEqual([sound.codec_name, sound.sample_rate, sound.channels], ['aac', '48000', 2]);
run('ffmpeg', ['-hide_banner', '-v', 'error', '-xerror', '-i', target, '-f', 'null', '-']);
if (preview) {
  console.log(`Private preview with voice slot pending: ${target}`);
  process.exit(0);
}
const bytes = await readFile(target);
const sha = createHash('sha256').update(bytes).digest('hex');
await writeFile(join(release, 'plumb-v3-demo-sha256.txt'), `${sha}  plumb-v3-demo.mp4\n`);
for (const file of ['PLUMB-V3-DEMO-SCRIPT.md', 'PLUMB-V3-DEMO-STORYBOARD.md', 'PLUMB-V3-DEMO-PROVENANCE.md',
  'PLUMB-V3-YOUTUBE-METADATA.md']) {
  await copyFile(join(root, file), join(release, file));
}
run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', target,
  '-vf', 'fps=1/17.5,scale=384:216,tile=5x2:padding=5:margin=5:color=0x0b130f', '-frames:v', '1', '-y', join(release, 'plumb-v3-demo-contact-sheet.png')]);
console.log(JSON.stringify({ target, duration, sha256: sha, voiceVerifiedAt: voice.verifiedAt }, null, 2));
