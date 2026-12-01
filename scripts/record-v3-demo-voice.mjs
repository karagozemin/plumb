import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { resolve, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { LensController } from '../src/lens.ts';
import { pcm16Wav } from '../shared/transcription.ts';
import { parseVoiceIntent } from '../shared/voice.ts';

const origin = new URL(process.env.PLUMB_URL ?? 'http://127.0.0.1:5173').origin;
assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/, 'Use the local PLUMB server.');
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const output = resolve(args.find(arg => arg !== '--check') ?? '.plumb/release');
const env = parseEnv(await readFile('.env', 'utf8'));
const token = env.PLUMB_DEMO_ACCESS_TOKEN;
assert.ok(token && token.length >= 32, 'A local PLUMB unlock token is required.');

const listing = spawnSync('ffmpeg', ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''],
  { encoding: 'utf8', maxBuffer: 1_000_000 });
const audioDevices = listing.stderr?.split('AVFoundation audio devices:')[1] ?? '';
const deviceIndex = /\[(\d+)\] MacBook Air (?:Mikrofonu|Microphone)\b/.exec(audioDevices)?.[1];
assert.ok(deviceIndex, 'AVFoundation did not list the MacBook Air microphone.');

const headers = { Authorization: `Bearer ${token}` };
const modes = await (await fetch(`${origin}/api/modes`, { signal: AbortSignal.timeout(5_000) })).json();
assert.deepEqual(modes.demoVenues, ['okx-demo'], 'Run the OKX-only local demo server.');
assert.equal(modes.transcription?.provider, 'whisper.cpp/local', 'Local Whisper is required.');
const paperSessionResponse = await fetch(`${origin}/api/paper/session`, {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: '{}', signal: AbortSignal.timeout(5_000),
});
assert.equal(paperSessionResponse.status, 201, 'Could not open the local Paper transcription session.');
const { id: paperSession } = await paperSessionResponse.json();
assert.ok(paperSession, 'The Paper session has no identity.');

function transcribe(wav, source) {
  return fetch(`${origin}/api/paper/voice/transcribe`, {
    method: 'POST', headers: { Authorization: `Bearer ${paperSession}`, Origin: origin,
      'Content-Type': 'audio/wav', 'X-PLUMB-Audio-Source': source },
    body: wav, signal: AbortSignal.timeout(25_000),
  });
}

// Probe the exact authenticated route with an empty body before asking for live speech.
const probe = await transcribe(new Uint8Array(), 'BROWSER_MIC');
assert.equal(probe.status, 400, 'The local transcription route did not accept the Paper session.');
assert.equal((await probe.json()).code, 'INVALID_AUDIO');

async function get(path) {
  const response = await fetch(`${origin}/api/demo/${path}`, { headers, signal: AbortSignal.timeout(20_000) });
  assert.equal(response.status, 200, `${path} read failed without creating a write.`);
  return response.json();
}
const api = {
  mode: 'demo',
  status: () => get('status'),
  portfolio: () => get('v2/portfolio'),
  v3Risks: () => get('v3/risk'),
  async transcribeVoice(pcm, source) {
    const wav = pcm16Wav(pcm);
    const response = await transcribe(wav, source).finally(() => wav.fill(0));
    const result = await response.json();
    assert.equal(response.status, 200, result.message || 'Local transcription failed.');
    assert.equal(result.remote, false, 'Expected local-only transcription.');
    assert.equal(result.provider, 'whisper.cpp/local');
    return result;
  },
};

function recordPcm() {
  return new Promise((resolveRecord, reject) => {
    const process = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'avfoundation', '-i', `:${deviceIndex}`,
      '-t', '5.5', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    process.stdout.on('data', chunk => chunks.push(chunk));
    let error = '';
    process.stderr.on('data', chunk => { error += String(chunk); });
    process.on('error', reject);
    process.on('close', code => {
      const recording = Buffer.concat(chunks);
      for (const chunk of chunks) chunk.fill(0);
      if (code === 0) resolveRecord(recording);
      else {
        recording.fill(0);
        reject(new Error(error || `ffmpeg exited ${code}`));
      }
    });
  });
}

const lens = new LensController(api, () => undefined);
lens.start();
const prompts = ['What is my biggest risk?', 'Show funding costs.'];
const expected = ['BIGGEST_RISK', 'FUNDING_COSTS'];
let input;
const evidence = [];
try {
  const readyUntil = Date.now() + 20_000;
  while ((!lens.portfolio?.items.length || lens.selectedAdvancedRisk?.funding.status !== 'AVAILABLE') && Date.now() < readyUntil) {
    await new Promise(resolveWait => setTimeout(resolveWait, 150));
  }
  assert.ok(lens.portfolio?.items.length && lens.selectedAdvancedRisk?.funding.status === 'AVAILABLE',
    'Authenticated read-only voice context did not become fresh.');
  console.log(`Audio source: MacBook Air Mikrofonu · AVFoundation index ${deviceIndex} · 16 kHz mono.`);
  console.log('Local Whisper route and authenticated OKX Demo read-only context verified.');
  if (!checkOnly) {
    await mkdir(output, { recursive: true });
    input = createInterface({ input: process.stdin, output: process.stdout });
  }
  for (let index = 0; input && index < prompts.length; index++) {
    await input.question(`\n${index + 1}/2 Press Enter, then say exactly: “${prompts[index]}” `);
    console.log('Recording for 5.5 seconds…');
    const raw = await recordPcm();
    const clip = pcm16Wav(raw);
    try {
      await lens.capturedVoice(raw, 'BROWSER_MIC');
      assert.ok(raw.every(value => value === 0), 'Lens did not zeroize the raw PCM buffer.');
      const state = lens.voiceState;
      assert.equal(state.phase, 'RESULT', state.message);
      assert.equal(parseVoiceIntent(state.transcript).kind, expected[index], state.message);
      await writeFile(join(output, `voice-command-${index + 1}.wav`), clip, { mode: 0o600 });
      evidence.push({ prompt: prompts[index], transcript: state.transcript, intent: expected[index],
        provider: state.provider, source: 'MacBook Air Mikrofonu', applicationResponse: state.message,
        audioSha256: createHash('sha256').update(clip).digest('hex') });
      console.log(`✓ ${state.transcript} → ${expected[index]} → ${state.message}`);
    } finally {
      raw.fill(0);
      clip.fill(0);
    }
  }
  if (!checkOnly) {
    const outputEvidence = { verifiedAt: new Date().toISOString(), source: 'MacBook Air Mikrofonu',
      capture: { interface: 'AVFoundation', sampleRateHz: 16000, channels: 1 }, provider: 'whisper.cpp/local',
      transcriptionRoute: '/api/paper/voice/transcribe', responseContext: 'AUTHENTICATED_OKX_DEMO_READ_ONLY',
      rawPcmZeroized: true, authorizationCreated: false, exchangeWritePerformed: false,
      physicalG2Verified: false, commands: evidence };
    await writeFile(join(output, 'voice-evidence.json'), JSON.stringify(outputEvidence, null, 2) + '\n', { mode: 0o600 });
    console.log(`Saved genuine command audio and sanitized evidence under ${output}.`);
  }
} finally {
  lens.stop();
  input?.close();
}
