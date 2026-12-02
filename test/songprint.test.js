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
