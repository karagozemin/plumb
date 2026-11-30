import assert from 'node:assert/strict';
import test from 'node:test';
import { G2VoiceSession } from '../src/g2-voice.ts';

test('G2 voice opens explicitly, captures PCM, closes before transcription and zeroizes after use', async () => {
  const controls: boolean[] = [];
  const phases: string[] = [];
  let received: Uint8Array | null = null;
  const session = new G2VoiceSession(async open => { controls.push(open); return true; }, {
    listening: source => phases.push(`listen:${source}`),
    transcribing: source => phases.push(`transcribe:${source}`),
    complete: async pcm => { received = pcm; assert.deepEqual(controls, [true, false]); },
    failed: message => phases.push(`failed:${message}`),
  });
  await session.start('SIMULATOR_MIC');
  session.append(new Uint8Array([1, 0, 2, 0]));
  await session.stop();
  assert.deepEqual(phases, ['listen:SIMULATOR_MIC', 'transcribe:SIMULATOR_MIC']);
  assert.deepEqual([...(received ?? new Uint8Array())], [0, 0, 0, 0]);
});

test('G2 voice fails safely when activation fails and cancellation always closes capture', async () => {
  const failed: string[] = [];
  const controls: boolean[] = [];
  const rejected = new G2VoiceSession(async open => { controls.push(open); return false; }, {
    listening: () => undefined, transcribing: () => undefined, complete: async () => undefined,
    failed: message => failed.push(message),
  });
  await rejected.start('EVEN_HUB_AUDIO_UNVERIFIED');
  assert.deepEqual(failed, ['Microphone activation failed.']);
  const active = new G2VoiceSession(async open => { controls.push(open); return true; }, {
    listening: () => undefined, transcribing: () => undefined, complete: async () => undefined,
    failed: message => failed.push(message),
  });
  await active.start('SIMULATOR_MIC');
  active.cancel('Cancelled by test.');
  assert.equal(controls.at(-1), false);
  assert.equal(failed.at(-1), 'Cancelled by test.');
});
