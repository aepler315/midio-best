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
  assert.ok(Math.abs(stereo.stage.pan[1]) < 1e-6);
  assert.equal(stereo.stage.spread[1], 1);
  assert.equal(mono.stage.spread[1], 0);
  assert.equal(stereo.startSeconds, mono.startSeconds);
  for (const key of ['chroma', 'tone']) {
    assert.equal(stereo[key].length, mono[key].length);
    for (let i = 0; i < mono[key].length; i++) {
      assert.ok(Math.abs(stereo[key][i] - mono[key][i]) < 1e-4, key + ':' + i);
    }
  }
});

test('the local stereo image separates panning from channel decorrelation', () => {
  const rate = 22050;
  const sine = Float32Array.from({ length: rate * 20 }, (_, i) =>
    0.2 * Math.sin(2 * Math.PI * 220 * i / rate));
  const left = sine.map((x, i) => i >= 5 * rate && i < 10 * rate ? 0 : x);
  const right = sine.map((x, i) => i < 5 * rate ? 0 : i < 15 * rate ? x
    : 0.2 * Math.sin(2 * Math.PI * 330 * i / rate));
  const { stage: { pan, spread } } = analyze([left, right], rate);
  assert.equal(pan[2], -1);
  assert.equal(pan[7], 1);
  assert.ok(Math.abs(pan[12]) < 1e-6);
  assert.ok(Math.abs(pan[17]) < 0.01);
  for (const i of [2, 7, 12]) assert.ok(spread[i] < 1e-4);
  assert.ok(Math.abs(spread[17] - Math.SQRT1_2) < 0.01);
});

test('center bass cannot bury the stereo direction of a quieter midrange line', () => {
  const rate = 22050;
  const bass = Float32Array.from({ length: rate * 4 }, (_, i) =>
    0.6 * Math.sin(2 * Math.PI * 80 * i / rate));
  const lead = bass.map((x, i) => x + 0.15 * Math.sin(2 * Math.PI * 660 * i / rate));
  const left = analyze([lead, bass], rate).stage;
  const right = analyze([bass, lead], rate).stage;
  assert.ok(right.pan[1] > 0.99);
  assert.ok(Math.abs(left.pan[1] + right.pan[1]) < 1e-6);
  assert.ok(Math.abs(left.spread[1] - right.spread[1]) < 1e-6);
  const bassOnly = analyze([bass, new Float32Array(bass.length)], rate).stage;
  assert.ok(Math.abs(bassOnly.pan[1]) < 0.001, 'out-of-band leakage should not steer the lights');
});

test('spectral bursts distinguish pulsed and steady tones independently of gain', () => {
  const rate = 22050;
  const signal = Float32Array.from({ length: rate * 14 }, (_, i) => {
    const t = i / rate;
    if ((t > 4 && t < 9) || (t >= 9 && t % 0.5 > 0.08)) return 0;
    return 0.2 * Math.sin(2 * Math.PI * 220 * t);
  });
  const { stage } = analyze([signal], rate);
  const quiet = analyze([signal.map(x => x / 8)], rate).stage;
  assert.ok(stage.burst[2] < 0.01);
  assert.ok(stage.burst[11] > 0.25);
  for (const key of ['pan', 'spread', 'burst']) {
    assert.equal(stage[key][6], 0);
    assert.deepEqual(quiet[key], stage[key]);
    assert.ok(stage[key].every(x => x >= 0 && x <= 1));
  }
});
