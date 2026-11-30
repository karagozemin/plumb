import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseVoiceIntent } from '../shared/voice.ts';

const origin = new URL(process.env.PLUMB_URL ?? 'http://127.0.0.1:5173').origin;
const deviceIndex = process.env.PLUMB_MAC_MIC_INDEX ?? '1';
const listing = spawnSync('ffmpeg', ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''],
  { encoding: 'utf8', maxBuffer: 1_000_000 });
const devices = listing.stderr || '';
assert.ok(devices.includes(`[${deviceIndex}] MacBook Air Mikrofonu`),
  `AVFoundation audio device ${deviceIndex} must be MacBook Air Mikrofonu.`);

const sessionResponse = await fetch(origin + '/api/paper/session', { method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
assert.equal(sessionResponse.status, 201, 'Paper voice verification session could not be created.');
const session = await sessionResponse.json();
const commands = [
  ['What is my biggest risk?', 'BIGGEST_RISK'],
  ['Why did my hedge break?', 'WHY_BROKEN'],
  ['Show funding costs.', 'FUNDING_COSTS'],
  ['Compare repair options.', 'COMPARE_REPAIRS'],
  ['Prepare a repair.', 'PREPARE_REPAIR'],
];
const input = createInterface({ input: process.stdin, output: process.stdout });
const directory = await mkdtemp(join(tmpdir(), 'plumb-voice-proof-'));
const evidence = [];

function record(path) {
  return new Promise((resolve, reject) => {
    const job = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'avfoundation', '-i', `:${deviceIndex}`,
      '-t', '6', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-y', path], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    job.stderr.on('data', chunk => { error += String(chunk); });
    job.on('error', reject);
    job.on('exit', code => code === 0 ? resolve() : reject(new Error(error || `ffmpeg exited ${code}`)));
  });
}

try {
  console.log(`Audio source: MacBook Air Mikrofonu · AVFoundation index ${deviceIndex} · 16 kHz mono.`);
  console.log('Each recording lasts six seconds. Raw audio is deleted immediately after transcription.');
  for (let index = 0; index < commands.length; index++) {
    const [prompt, expected] = commands[index];
    await input.question(`\n${index + 1}/5 Press Enter, then say exactly: “${prompt}” `);
    const path = join(directory, `command-${index}.wav`);
    await record(path);
    try {
      const audio = await readFile(path);
      const response = await fetch(origin + '/api/paper/voice/transcribe', { method: 'POST',
        headers: { Origin: origin, Authorization: `Bearer ${session.id}`, 'Content-Type': 'audio/wav',
          'X-PLUMB-Audio-Source': 'BROWSER_MIC' }, body: audio });
      const result = await response.json();
      assert.equal(response.status, 200, result.message || 'Transcription failed.');
      const intent = parseVoiceIntent(result.text);
      assert.equal(intent.kind, expected, `Expected ${expected}, received ${intent.kind}: ${result.text}`);
      evidence.push({ prompt, transcript: result.text, intent: intent.kind, provider: result.provider,
        remote: result.remote, source: 'MacBook Air Mikrofonu', evidenceId: result.evidenceId });
      console.log(`✓ ${result.text} → ${intent.kind} (${result.provider})`);
    } finally {
      await rm(path, { force: true });
    }
  }
  console.log('\n' + JSON.stringify({ verifiedAt: new Date().toISOString(), rawAudioRetained: false, evidence }, null, 2));
} finally {
  input.close();
  await rm(directory, { recursive: true, force: true });
}
