import assert from 'node:assert/strict';
import test from 'node:test';
import { pcm16Wav } from '../shared/transcription.ts';
import { ConfiguredPcmTranscriber } from '../server/transcription.ts';

test('PCM is wrapped in a valid mono 16 kHz WAV without changing samples', () => {
  const wav = pcm16Wav(new Uint8Array([1, 0, 255, 127]));
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(wav.slice(8, 12)), 'WAVE');
  assert.equal(new DataView(wav.buffer).getUint32(24, true), 16_000);
  assert.equal(new DataView(wav.buffer).getUint16(34, true), 16);
  assert.deepEqual([...wav.slice(44)], [1, 0, 255, 127]);
  assert.throws(() => pcm16Wav(new Uint8Array([1])), /16-bit/);
});

test('remote transcription defaults unavailable and requires HTTPS plus explicit consent configuration', async () => {
  const disabled = new ConfiguredPcmTranscriber({});
  assert.equal(disabled.available, false);
  await assert.rejects(disabled.transcribe(new Uint8Array(48), 'SIMULATOR_MIC', true), /not configured/);
  assert.throws(() => new ConfiguredPcmTranscriber({ PLUMB_STT_ENDPOINT: 'http://localhost/transcribe' }), /HTTPS/);
  const noConsent = new ConfiguredPcmTranscriber({ PLUMB_STT_ENDPOINT: 'https://speech.example/v1/audio/transcriptions',
    PLUMB_STT_API_KEY: 'a-secure-placeholder-key', PLUMB_REMOTE_TRANSCRIPTION_CONSENT: 'false' });
  assert.equal(noConsent.available, false);
});
