import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/audio/songprint/analyze.js';

test('Songprint slices retain their position in a recording with a silent lead-in', () => {
  const sampleRate = 44100;
  const samples = new Float32Array(6 * sampleRate);
  for (let i = sampleRate; i < 5 * sampleRate; i++) {
    const frequency = i < 3 * sampleRate ? 220 : 293.66;
    samples[i] = Math.sin(2 * Math.PI * frequency * i / sampleRate) * 0.2;
  }

  const descriptor = analyze([samples], sampleRate);

  assert.ok(Math.abs(descriptor.startSeconds - 1) < 0.02);
  assert.ok(Math.abs(descriptor.durationSeconds - 4) < 0.15);
  assert.equal(descriptor.chroma.length, descriptor.slices * 12);
  assert.equal(descriptor.tone.length, descriptor.slices * 3);
  assert.notDeepEqual(descriptor.chroma.slice(0, 12), descriptor.chroma.slice(-12));
});

test('DC-offset lead-in is trimmed without a false onset', () => {
  const rate = 22050;
  const samples = new Float32Array(9 * rate).fill(0.03);
  for (let i = 4 * rate; i < 8 * rate; i++) {
    samples[i] += 0.2 * Math.sin(2 * Math.PI * 220 * i / rate);
  }
  const d = analyze([samples], rate);
  assert.ok(d);
  assert.ok(Math.abs(d.startSeconds - 4) < 0.025, String(d.startSeconds));
  assert.ok(Math.abs(d.durationSeconds - 4) < 0.15);
});

test('constant DC is not music', () => {
  assert.equal(analyze([new Float32Array(5 * 22050).fill(0.03)], 22050), null);
});

test('opposite-phase stereo retains harmonic geometry and recording tone', () => {
  const rate = 22050;
  const samples = Float32Array.from({length: rate * 4}, (_, i) =>
    0.2 * Math.sin(2 * Math.PI * 220 * i / rate));
  const mono = analyze([samples], rate);
  const stereo = analyze([samples, samples.map(x => -x)], rate);
  assert.ok(mono && stereo);
  assert.equal(stereo.stereoWidth, 1);
  assert.equal(stereo.startSeconds, mono.startSeconds);
  for (const key of ['chroma', 'tone']) {
    assert.equal(stereo[key].length, mono[key].length);
    for (let i = 0; i < mono[key].length; i++) {
      assert.ok(Math.abs(stereo[key][i] - mono[key][i]) < 1e-4, key + ':' + i);
    }
  }
});
