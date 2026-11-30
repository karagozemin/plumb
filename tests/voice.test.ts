import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVoiceIntent, PcmCapture, voiceCommand } from '../shared/voice.ts';

test('voice grammar maps supported inspection and preparation commands deterministically', () => {
  assert.deepEqual(parseVoiceIntent('What is my biggest risk?'), { kind: 'BIGGEST_RISK' });
  assert.deepEqual(parseVoiceIntent('Show my BTC hedge'), { kind: 'SHOW_HEDGE', asset: 'BTC' });
  assert.deepEqual(parseVoiceIntent('How much could I lose if ETH rises five percent?'),
    { kind: 'STRESS', asset: 'ETH', shockPct: '5' });
  assert.deepEqual(parseVoiceIntent('Compare my repair options'), { kind: 'COMPARE_REPAIRS' });
  assert.deepEqual(parseVoiceIntent('Prepare a repair'), { kind: 'PREPARE_REPAIR' });
});

test('voice cannot authorize or submit a financial action', () => {
  for (const phrase of ['confirm repair', 'submit order', 'buy BTC', 'execute this trade']) {
    const intent = parseVoiceIntent(phrase);
    assert.equal(intent.kind, 'UNKNOWN');
    assert.match(intent.kind === 'UNKNOWN' ? intent.reason : '', /cannot authorize/);
  }
  assert.deepEqual(parseVoiceIntent('cancel'), { kind: 'CANCEL' });
  assert.equal(voiceCommand('Show portfolio', 'SIMULATOR_MIC', ['risk:42']).source, 'SIMULATOR_MIC');
});

test('PCM capture validates 16-bit frames, duration and zeroizes cancelled buffers', () => {
  const capture = new PcmCapture(16_000, 1_000);
  capture.append(new Uint8Array([1, 0, 2, 0]));
  assert.deepEqual([...capture.finish()], [1, 0, 2, 0]);
  assert.throws(() => capture.append(new Uint8Array([0, 0])), /closed/);
  assert.throws(() => new PcmCapture().append(new Uint8Array([1])), /16-bit/);
  const bounded = new PcmCapture(16_000, 1_000);
  assert.throws(() => bounded.append(new Uint8Array(32_002)), /maximum duration/);
  const cancelled = new PcmCapture();
  cancelled.append(new Uint8Array([9, 0]));
  cancelled.cancel();
  assert.throws(() => cancelled.finish(), /closed/);
});
