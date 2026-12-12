import test from 'node:test';
import assert from 'node:assert/strict';
import { localBeatPeriodMs } from '../src/audio/BeatGrid.js';
import { estimateTempo, buildDriftAwareBarGrid } from '../src/audio/OnsetDetector.js';
import { BeatAnchor } from '../src/sim/BeatAnchor.js';

const bars = [
  { ms: 75, numerator: 4, denominator: 4 },
  { ms: 2075, numerator: 3, denominator: 4 },
  { ms: 3425, numerator: 6, denominator: 8 },
  { ms: 4625, numerator: 6, denominator: 8 },
];

test('the measured pulse wins over syncopation, including on pickups and backward seeks', () => {
  const anchor = new BeatAnchor();
  for (const [time, expected, phase] of [
    [0, 500, 75], [575, 500, 75], [2075, 450, 2075], [3425, 400, 3425],
    [5000, 400, 3425], [1200, 500, 75],
  ]) {
    const period = localBeatPeriodMs(bars, time, 191, anchor);
    assert.equal(period, expected);
    anchor.setSongBeatMs(period, time);
    assert.equal(anchor.anchorMs, phase);
    assert.equal(anchor.phaseRad(phase), 0);
  }
});

test('free time, a single bar, and a degenerate grid keep the live timing fallback', () => {
  for (const grid of [[], [bars[0]], [{ ms: 1 }, { ms: 1 }], [{ ms: 0 }, {}]]) {
    assert.equal(localBeatPeriodMs(grid, 1000, 610), 610);
  }
});

test('the recorded pulse leaves manual calibration and intra-bar sync corrections intact', () => {
  const anchor = new BeatAnchor();
  localBeatPeriodMs(bars, 100, 500, anchor);
  anchor.anchorMs += 12;
  localBeatPeriodMs(bars, 200, 500, anchor);
  assert.equal(anchor.anchorMs, 87);
  anchor.tap(250);
  localBeatPeriodMs(bars, 2710, 500, anchor);
  assert.equal(anchor.anchorMs, 250);
});

test('asymmetric attacks on a six-minute groove retain downbeat phase to the outro', () => {
  const rate = 48000 / 512, bpm = 116.05, durationMs = 369000;
  const period = rate * 60 / bpm;
  const flux = new Float32Array(Math.round(rate * durationMs / 1000));
  const kicks = [];
  // Rounded hops split a broad attack differently on each beat. Even a
  // 0.1 BPM bias accumulates more than half a beat without re-locking.
  const phase = 7;
  for (let beat = 0; phase + beat * period < flux.length - period; beat++) {
    const i = Math.round(phase + beat * period);
    flux[i] = beat % 4 === 0 ? 1 : 0.8;
    flux[i + 1] = 0.8 * flux[i];
    flux[i + 2] = 0.45 * flux[i];
    flux[i + 3] = 0.2 * flux[i];
    flux[Math.round(phase + (beat + 0.5) * period)] = 0.15;
    kicks.push(i);
  }
  const t = estimateTempo(flux, rate, kicks);
  const grid = buildDriftAwareBarGrid(t.firstBarMs, durationMs, t.beatsPerBar, rate, t.curve, t.tau);
  assert.equal(grid.length, Math.ceil((durationMs - phase * 1000 / rate) / (240000 / bpm)));
  for (const [i, bar] of grid.entries()) {
    const expected = (phase + 4 * i * period) * 1000 / rate;
    assert.ok(Math.abs(bar.ms - expected) < 25, `bar ${i} drifted ${bar.ms - expected} ms`);
  }
});
