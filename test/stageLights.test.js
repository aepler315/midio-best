import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, HOP, RATE, WINDOW } from '../src/audio/songprint/analyze.js';
import { FACETS, sampleStageLights } from '../src/audio/songprint/stageLights.js';
import { WeatherDirector } from '../src/sim/WeatherDirector.js';
import { StageAtmosphere } from '../src/render/StageAtmosphere.js';

const sine = (hz, t) => Math.sin(hz * 2 * Math.PI * t);

test('a real mix drives a continuous three-way lead and preserves per-band stereo balance', () => {
  const left = Float32Array.from({ length: RATE * 13 }, (_, i) => {
    const t = i / RATE;
    if (t > 6 && t < 7) return 0;
    return t < 4 ? 0.2 * sine(75, t) : 0.12 * (sine(75, t) + sine(250, t) + sine(850, t));
  });
  const right = left.map((x, i) => i < 9 * RATE ? x : 0.12 * (
    sine(440, i / RATE) + sine(1200, i / RATE) + sine(3200, i / RATE)));
  const { lights } = analyze([left, right], RATE);
  const swapped = analyze([right, left], RATE).lights;
  assert.equal(lights.firstSec, WINDOW / (2 * RATE));
  assert.equal(lights.stepSec, HOP / RATE);
  const at = t => sampleStageLights(lights, t, 1);
  assert.ok(at(3).arch > 0.95);
  assert.equal(at(6.5).level, 0);
  assert.ok(at(12).wings > 0.95);
  assert.ok(at(12).pans[0] < -0.99 && at(12).pans[6] > 0.99);
  let maxBeams = 0, blends = 0;
  for (let j = 0; j < 13 * 60; j++) {
    const sample = at(j / 60);
    const other = sampleStageLights(swapped, j / 60, 1);
    const { arch, beams, wings, level, pans, bands } = sample;
    assert.ok([arch, beams, wings, level, ...bands].every(x => x >= 0 && x <= 1));
    assert.ok(Math.abs(arch + beams + wings - 1) < 1e-10);
    assert.equal(arch * wings, 0);
    assert.ok(Math.abs(beams - other.beams) < 1e-5);
    assert.ok(pans.every((x, i) => Math.abs(x + other.pans[i]) < 1e-5));
    if (level > 0.1 && beams > 0.05 && beams < 0.95) blends++;
    maxBeams = Math.max(maxBeams, beams);
  }
  assert.ok(blends >= 10 && maxBeams > 0.99);
});

test('trimmed mono cues have a stable center, deterministic history and a silent coda', () => {
  const samples = Float32Array.from({ length: 8 * RATE }, (_, i) =>
    i < RATE || i > RATE * 7 ? 0 : 0.2 * sine(i < 4 * RATE ? 110 : 920, i / RATE));
  const print = analyze([samples], RATE);
  const weather = new WeatherDirector();
  const at = (songSec, unravel = 0) => {
    weather.update(1000 * songSec, 1 / 60, { songSec, unravel });
    return weather.state.stageLights;
  };
  weather.setSongprint(print);
  assert.equal(at(0.5).level, 0);
  // Two sustained notes sit near the two crossfade thresholds. Mono
  // changes spectral drive without creating artificial stereo motion.
  assert.ok(at(3).arch > 0.4 && at(3).wings === 0);
  assert.ok(at(6).wings > 0.4 && at(6).arch === 0);
  const first = at(4.12);
  assert.ok(first.pans.every(pan => pan === 0));
  assert.notDeepEqual(first.bands, first.echoes);
  assert.equal(at(6, 1).level, 0);
  assert.equal(at(7.5).level, 0);
  weather.seekTo();
  assert.deepEqual(at(4.12), first);
  weather.setSongprint({ ...print, lights: undefined });
  assert.equal(at(4.12), null);
});

test('handoffs fade the beams independently of kicks, respect inherited opacity and bypass reduced flash', () => {
  const sky = new StageAtmosphere(3);
  const canvas = { width: 1280, height: 720 };
  const faces = new Array(FACETS).fill(0.5);
  const lights = { arch: 1, wings: 0, beams: 0, level: 1, bands: faces, echoes: faces, pans: faces };
  function capture(overrides = {}, reducedFlash = false, fullEffects = true) {
    const strokes = [], fills = [], stack = [];
    const ctx = {
      globalAlpha: 0.5, globalCompositeOperation: 'source-over',
      save() { stack.push([this.globalAlpha, this.globalCompositeOperation]); },
      restore() { [this.globalAlpha, this.globalCompositeOperation] = stack.pop(); },
      fill() { fills.push(this.globalAlpha); }, stroke() { strokes.push(this.globalAlpha); },
      translate() {}, rotate() {}, scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
      createLinearGradient() { return { addColorStop() {} }; },
    };
    const options = { lights: { ...lights, ...overrides }, timeMs: 1032, hue: 190, gain: 0.8,
      reducedFlash, fullEffects };
    sky.drawFacets(ctx, canvas, options);
    const facets = fills.splice(0);
    sky.drawBeams(ctx, canvas, 450, options);
    assert.equal(ctx.globalAlpha, 0.5);
    assert.equal(ctx.globalCompositeOperation, 'source-over');
    assert.equal(stack.length, 0);
    return { facets, strokes, beams: fills };
  }
  const solo = capture();
  assert.equal(solo.strokes.length, 2 * FACETS);
  assert.equal(solo.beams.length, 0);
  assert.equal(capture({ level: 0 }).strokes.length, 0);
  assert.equal(capture({}, false, false).strokes.length, FACETS);
  const blend = capture({ arch: 0, wings: 0.5, beams: 0.5 });
  assert.ok(blend.strokes.every(v => v === 0.2));
  assert.ok(blend.beams.length > 0 && blend.beams.every(v => v > 0 && v < 0.2));
  sky.onKick(1000, 1);
  assert.ok(capture().beams.some(v => v > 0));
  assert.equal(capture({}, true).strokes.length, 0);
  assert.deepEqual(capture({}, true), capture({ arch: 0, beams: 1 }, true));
});
