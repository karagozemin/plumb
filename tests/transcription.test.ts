import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { pcm16Wav } from '../shared/transcription.ts';
import { ConfiguredPcmTranscriber } from '../server/transcription.ts';
import { pcm16FromFloat } from '../src/browser-voice.ts';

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

test('browser microphone samples downsample to signed 16-bit 16 kHz PCM', () => {
  const source = Float32Array.from({ length: 48_000 }, (_, index) => Math.sin(index / 12) * 0.5);
  const pcm = pcm16FromFloat(source, 48_000);
  assert.equal(pcm.byteLength, 32_000);
  assert.notEqual(new DataView(pcm.buffer).getInt16(200, true), 0);
  assert.throws(() => pcm16FromFloat(new Float32Array(), 48_000), /non-empty/);
});

test('local Whisper is preferred, identifies its provider and removes temporary audio', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'plumb-local-stt-test-'));
  const model = join(directory, 'model.bin');
  const binary = join(directory, 'whisper-fixture');
  try {
    await writeFile(model, 'fixture');
    await writeFile(binary, '#!/bin/sh\nprintf "What is my biggest risk?\\n"\n');
    await chmod(binary, 0o700);
    const local = new ConfiguredPcmTranscriber({ PLUMB_LOCAL_WHISPER_MODEL: model,
      PLUMB_LOCAL_WHISPER_BINARY: binary });
    assert.equal(local.available, true);
    assert.equal(local.provider, 'whisper.cpp/local');
    const result = await local.transcribe(pcm16Wav(new Uint8Array([1, 0, 2, 0])), 'BROWSER_MIC', false);
    assert.deepEqual({ text: result.text, provider: result.provider, remote: result.remote, source: result.source },
      { text: 'What is my biggest risk?', provider: 'whisper.cpp/local', remote: false, source: 'BROWSER_MIC' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
