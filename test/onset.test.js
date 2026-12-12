import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bandEnvelope, envelopeFrameCount, detectRhythmOnsets, estimateTempo, extractPseudoLane,
  estimateSustainMs, mixBandEnvelopes, globalBandReferences, normalizeBands, estimateTempoCurve,
  buildDriftAwareBarGrid,
} from '../src/audio/OnsetDetector.js';
import { Role } from '../src/core/NoteEvent.js';
import { clamp } from '../src/utils/math.js';

test('band envelopes preserve energy in opposing stereo channels', () => {
  const left = new Float32Array(1024).fill(0.5);
  const right = new Float32Array(1024).fill(-0.5);
  const audio = { length: left.length, numberOfChannels: 2, getChannelData: i => [left, right][i] };
  assert.equal(bandEnvelope(audio, 1)[0], 0.5);
});

test('band envelopes cover the recording tail and retain the level of short clips', () => {
  const tail = new Float32Array(1025);
  tail[1024] = 1;
  const audio = { length: tail.length, numberOfChannels: 1, getChannelData: () => tail };
  const levels = bandEnvelope(audio, envelopeFrameCount(audio.length, 44100).numFrames);
  assert.equal(levels.length, 2);
  assert.ok(levels[1] > 0.04);

  const short = { length: 64, numberOfChannels: 1, getChannelData: () => new Float32Array(64).fill(0.5) };
  assert.equal(bandEnvelope(short, 1)[0], 0.5);
});

function silentBands(n) {
  return Array.from({ length: 7 }, () => new Float32Array(n));
}

test('detectRhythmOnsets finds periodic kicks and hats, classified correctly', () => {
  const rate = 86;
  const n = Math.round(rate * 8);
  const bands = silentBands(n);
  const periodFrames = Math.round(rate * 0.5); // 500ms period

  const kickFrames = [];
  for (let f = 0; f < n; f += periodFrames) {
    bands[0][f] = 0.9; bands[1][f] = 0.6;
    kickFrames.push(f);
  }
  const hatFrames = [];
  for (let f = Math.round(periodFrames / 2); f < n; f += periodFrames) {
    bands[5][f] = 0.7; bands[6][f] = 0.5;
    hatFrames.push(f);
  }

  const { onsets } = detectRhythmOnsets(bands, bands, rate, 1);
  const kicks = onsets.filter((o) => o.kick);
  const hats = onsets.filter((o) => o.type === 'HAT');

  assert.ok(kicks.length >= kickFrames.length - 2, `expected ~${kickFrames.length} kicks, got ${kicks.length}`);
  for (const k of kicks) assert.equal(k.pitch, 36);
  assert.ok(hats.length >= hatFrames.length - 2, `expected ~${hatFrames.length} hats, got ${hats.length}`);
  for (const h of hats) assert.equal(h.pitch, 42);
});

test('hats over a held bass note do not retrigger the kick choreography', () => {
  const bands = silentBands(400);
  bands[1].fill(0.8);
  for (let f = 10; f < 400; f += 40) bands[5][f] = 0.6;
  const { onsets } = detectRhythmOnsets(bands, bands, 86);
  assert.equal(onsets.length, 10);
  assert.ok(onsets.every(event => event.type === 'HAT' && !event.kick));
});

test('a delayed sub attack under a held chord keeps its initial click timestamp', () => {
  const bands = silentBands(400);
  bands[3].fill(1);
  for (let f = 10; f < 400; f += 40) {
    bands[5][f] = 0.22;
    bands[0][f + 1] = 0.4;
  }
  const normalized = normalizeBands(bands, 86);
  // Reproduce a bright initial click followed by a quieter low-band rise.
  for (let f = 10; f < 400; f += 40) normalized[0][f + 1] *= 0.5;
  const { onsets } = detectRhythmOnsets(normalized, bands, 86);
  assert.equal(onsets.length, 10);
  assert.ok(onsets.every(event => event.frame % 40 === 10 && event.kick));
});

test('estimateTempo recovers BPM and a confident score from a periodic onset envelope', () => {
  const rate = 86;
  const bpmTrue = 128;
  const periodFrames = Math.round((rate * 60) / bpmTrue);
  const n = rate * 20;
  const O = new Float32Array(n);
  const kickFrames = [];
  for (let f = 0; f < n; f += periodFrames) { O[f] = 1; kickFrames.push(f); }

  const tempo = estimateTempo(O, rate, kickFrames);
  assert.ok(Math.abs(tempo.bpm - bpmTrue) < 3, `expected ~${bpmTrue}bpm, got ${tempo.bpm}`);
  assert.ok(tempo.confidence > 0.25, `expected confident tempo, got ${tempo.confidence}`);
  assert.equal(tempo.freeTime, false);
});

test('estimateTempo reports low confidence / freeTime on pure noise', () => {
  const rate = 86;
  const n = rate * 10;
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const O = Float32Array.from({ length: n }, () => rand());
  const tempo = estimateTempo(O, rate, []);
  assert.ok(tempo.confidence < 0.6); // noise shouldn't produce a strongly confident periodicity
});

function roundedBeatEnvelope(rate, bpm, durationSec) {
  const O = new Float32Array(rate * durationSec);
  const kickFrames = [];
  const period = rate * 60 / bpm;
  const phase = 10;
  for (let beat = 0; phase + beat * period < O.length - 1; beat++) {
    const frame = Math.round(phase + beat * period);
    const downbeat = beat % 4 === 0;
    O[frame] = downbeat ? 1 : 0.55;
    if (downbeat) kickFrames.push(frame);
  }
  return { O, kickFrames, phaseMs: phase * 1000 / rate };
}

test('estimateTempo follows the full pulse when kicks only mark accented downbeats', () => {
  const rate = 86, bpm = 134.2;
  const { O, kickFrames } = roundedBeatEnvelope(rate, bpm, 180);
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.ok(Math.abs(tempo.bpm - bpm) < 0.3, `expected ${bpm} BPM, got ${tempo.bpm}`);
  assert.equal(tempo.freeTime, false);
  assert.equal(tempo.beatsPerBar, 4);
});

test('estimateTempo aligns noninteger-frame beats without accumulating bar drift', () => {
  const rate = 86, bpm = 180.2, durationSec = 180;
  const { O, kickFrames, phaseMs } = roundedBeatEnvelope(rate, bpm, durationSec);
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.ok(Math.abs(tempo.bpm - bpm) < 0.3, `expected ${bpm} BPM, got ${tempo.bpm}`);
  assert.equal(tempo.beatsPerBar, 4);
  assert.ok(Math.abs(tempo.firstBarMs - phaseMs) < 20, `first bar was ${tempo.firstBarMs} ms`);
  const grid = buildDriftAwareBarGrid(tempo.firstBarMs, durationSec * 1000, tempo.beatsPerBar, rate, tempo.curve, tempo.tau);
  const bar = 120;
  const expectedMs = phaseMs + bar * 4 * 60000 / bpm;
  assert.ok(grid.length > bar, 'bar grid should cover the recording');
  assert.ok(Math.abs(grid[bar].ms - expectedMs) < 50, `bar ${bar} was ${grid[bar].ms} ms, expected ${expectedMs} ms`);
});

test('estimateTempo can hear a pulse near 200 BPM on a 48 kHz recording', () => {
  const rate = 48000 / 512, bpm = 199.6;
  const { O, kickFrames } = roundedBeatEnvelope(rate, bpm, 180);
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.ok(Math.abs(tempo.bpm - bpm) < 0.3, `expected ${bpm} BPM, got ${tempo.bpm}`);
});

test('estimateTempo keeps a slower pulse through a quieter eighth-note pattern', () => {
  const rate = 44100 / 512, bpm = 60;
  const { O, kickFrames } = roundedBeatEnvelope(rate, bpm, 180);
  for (let frame = 10 + rate / 2; frame < O.length - 1; frame += rate) O[Math.round(frame)] = 0.15;
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.ok(Math.abs(tempo.bpm - bpm) < 0.3, `expected ${bpm} BPM, got ${tempo.bpm}`);
});

test('extractPseudoLane emits MELODY notes from a varying MID band', () => {
  const rate = 86;
  const n = rate * 6;
  const bands = silentBands(n);
  for (let f = 0; f < n; f += Math.round(rate * 0.4)) {
    bands[3][f] = 0.8;
    bands[2][f] = 0.2;
    bands[4][f] = 0.4;
  }
  const notes = extractPseudoLane(bands, rate, { bandIndices: [2, 3, 4], pitchLo: 60, pitchHi: 96, role: Role.MELODY });
  assert.ok(notes.length > 3);
  for (const n2 of notes) {
    assert.ok(n2.pitch >= 60 && n2.pitch <= 96);
    assert.equal(n2.role, Role.MELODY);
  }
});

test('extractPseudoLane events carry their analysis frame for downstream pitch/duration refinement', () => {
  const rate = 86;
  const n = rate * 4;
  const bands = silentBands(n);
  for (let f = 0; f < n; f += Math.round(rate * 0.5)) bands[3][f] = 0.9;
  const notes = extractPseudoLane(bands, rate, { bandIndices: [2, 3, 4], pitchLo: 60, pitchHi: 96, role: Role.MELODY });
  assert.ok(notes.length > 0);
  for (const note of notes) {
    assert.ok(Number.isInteger(note.frame) && note.frame >= 0 && note.frame < n);
    assert.ok(Math.abs((note.frame / rate) * 1000 - note.tMs) < 1e-6, 'frame and tMs must agree');
  }
});

test('estimateSustainMs: a long plateau sustains, a transient spike stays near the floor, both clamped', () => {
  const rate = 86;
  const env = new Float32Array(rate * 4);
  // A 1s plateau starting at frame 43 (0.5s), then silence.
  for (let f = 43; f < 43 + rate; f++) env[f] = 0.8;
  const sustained = estimateSustainMs(env, rate, 43);
  assert.ok(Math.abs(sustained - 1000) < 120, `expected ~1000ms sustain, got ${sustained}`);

  // A single-frame spike.
  const spikeEnv = new Float32Array(rate * 2);
  spikeEnv[20] = 0.9;
  assert.equal(estimateSustainMs(spikeEnv, rate, 20), 120, 'a transient clamps to the minimum');

  // A plateau longer than the cap clamps to maxMs.
  const wall = new Float32Array(rate * 6);
  wall.fill(0.7);
  assert.equal(estimateSustainMs(wall, rate, 0), 1600);
});

test('mixBandEnvelopes averages exactly the requested bands', () => {
  const bands = silentBands(10);
  bands[2].fill(0.4);
  bands[3].fill(0.8);
  const mix = mixBandEnvelopes(bands, [2, 3]);
  for (const v of mix) assert.ok(Math.abs(v - 0.6) < 1e-6);
});

// --- True dynamics for EnergyCurves (globalBandReferences) ---------------

test('globalBandReferences: a band that only ever whispers gets a real (not full-scale) reference', () => {
  const rate = 86;
  const n = rate * 10;
  const loud = new Float32Array(n).fill(0.8); // one band roars the whole time
  const quiet = new Float32Array(n).fill(0.05); // another only ever whispers
  const [refLoud, refQuiet] = globalBandReferences([loud, quiet]);
  assert.ok(Math.abs(refLoud - 0.8) < 0.05, `expected the loud band's own reference near its true level, got ${refLoud}`);
  // Floored at 25% of the loudest band's reference -- not left to read its
  // own whisper as "full scale for this band".
  assert.ok(Math.abs(refQuiet - 0.25 * refLoud) < 0.01, `expected the sparse-band floor, got ${refQuiet}`);
});

test('globalBandReferences: the reference tracks the true 95th-percentile level, not a decayed max', () => {
  const rate = 86;
  const env = new Float32Array(rate * 20);
  for (let i = 0; i < env.length; i++) env[i] = i < rate * 15 ? 0.1 : 0.9; // quiet 15s, then loud
  const [ref] = globalBandReferences([env]);
  assert.ok(ref > 0.8, `expected the reference to reflect the loud stretch's true level, got ${ref}`);
});

test('quiet-intro / loud-chorus: EnergyCurves built from raw+reference reads them proportionally, unlike an AGC-normalized fill', () => {
  const rate = 86;
  const introFrames = rate * 15, chorusFrames = rate * 15;
  const raw = [new Float32Array(introFrames + chorusFrames)];
  for (let i = 0; i < introFrames; i++) raw[0][i] = 0.05; // a real whisper
  for (let i = introFrames; i < raw[0].length; i++) raw[0][i] = 0.9; // a real wall of sound
  const normAgc = normalizeBands(raw, rate); // the OLD path's per-band running-max AGC

  const [ref] = globalBandReferences(raw);
  const trueIntro = clamp(raw[0][10] / ref, 0, 1);
  const trueChorus = clamp(raw[0][introFrames + 10] / ref, 0, 1);
  assert.ok(trueChorus > trueIntro * 5, `true dynamics: chorus (${trueChorus}) must read far louder than the intro (${trueIntro})`);

  // The AGC path is exactly the failure mode this replaces: both sections
  // normalize toward 1 against their OWN local follower, erasing the gap
  // true dynamics preserve.
  const agcIntro = normAgc[0][introFrames - 10];
  const agcChorus = normAgc[0][introFrames + rate * 5]; // well after the AGC has caught up to the louder section
  assert.ok(agcIntro > 0.5, `AGC: the intro alone should have decayed its own follower down to near its own peak, got ${agcIntro}`);
  assert.ok(Math.abs(agcChorus - agcIntro) < 0.5, `AGC: intro and chorus should read similarly against their own local followers, got intro ${agcIntro} vs chorus ${agcChorus}`);
});

// --- The groove profile supervising the classifier ------------------------
//
// detectRhythmOnsets splits KICK/HAT/SNARE on fixed band shares -- one set of
// numbers for every listener and every genre. A warm GrooveFingerprint gets
// to override that with what the player themselves calls low and high. The
// non-negotiable property is that a cold profile changes nothing at all.

import { GrooveFingerprint, ROLE_LOW, ROLE_HIGH } from '../src/sim/GrooveFingerprint.js';

/** Band envelopes with a hit every `every` frames, shaped by `shape`. */
function pulseBands(frames, every, shape) {
  const raw = Array.from({ length: 7 }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    const hit = i % every === 0;
    for (let b = 0; b < 7; b++) raw[b][i] = (hit ? shape[b] : shape[b] * 0.02) + 1e-4;
  }
  return raw;
}

test('a cold groove profile classifies byte-identically to no profile at all', () => {
  const raw = pulseBands(600, 20, [0.7, 0.6, 0.2, 0.1, 0.05, 0.03, 0.02]);
  const norm = normalizeBands(raw, 86);
  const plain = detectRhythmOnsets(norm, raw, 86, 1);
  const cold = detectRhythmOnsets(norm, raw, 86, 1, new GrooveFingerprint());
  assert.equal(cold.onsets.length, plain.onsets.length);
  for (let i = 0; i < plain.onsets.length; i++) {
    assert.equal(cold.onsets[i].type, plain.onsets[i].type, `onset ${i} must not change`);
    assert.equal(cold.onsets[i].kick, plain.onsets[i].kick);
  }
});

test('a warm profile can reclassify a hit the fixed thresholds call a SNARE', () => {
  // A mid-heavy hit: low share ~0.33 and high share ~0.25 both miss the fixed
  // cutoffs, so the built-in rule files it as SNARE. A player who has spent
  // the song tapping F on exactly this sound means it as their kick.
  const shape = [0.20, 0.15, 0.25, 0.25, 0.12, 0.08, 0.05];
  const raw = pulseBands(600, 20, shape);
  const norm = normalizeBands(raw, 86);

  const plain = detectRhythmOnsets(norm, raw, 86, 1);
  assert.ok(plain.onsets.length > 0, 'fixture should produce onsets');
  assert.ok(plain.onsets.every((o) => o.type === 'SNARE'), 'the fixed rule hears snares here');

  const fp = new GrooveFingerprint();
  for (let i = 0; i < 40; i++) fp.observe({ role: ROLE_LOW, bands: shape, tMs: i * 100, energyNorm: 0.5 });
  for (let i = 0; i < 40; i++) {
    fp.observe({ role: ROLE_HIGH, bands: [0.02, 0.03, 0.05, 0.1, 0.3, 0.8, 0.7], tMs: i * 100, energyNorm: 0.5 });
  }

  const taught = detectRhythmOnsets(norm, raw, 86, 1, fp);
  assert.ok(taught.onsets.some((o) => o.kick), 'the player taught it that this is their kick');
});

// ── Meter detection ────────────────────────────────────────────────
//
// estimateTempo's downbeat search used to assume 4 beats/bar unconditionally
// -- `for (let m = 0; m < 4; m++)` -- so 4/4 was not just the default, it was
// the only reachable answer. A 3/4 waltz got bars 33% too long, throwing off
// every downstream consumer of the bar grid.

test('estimateTempo reads a 3/4 waltz (accented downbeat) as 3 beats/bar', () => {
  const rate = 86, bpm = 150, tau = Math.round((rate * 60) / bpm);
  const n = rate * 60;
  const O = new Float32Array(n);
  const kickFrames = [];
  let beat = 0;
  for (let f = 0; f < n; f += tau, beat++) {
    O[f] = beat % 3 === 0 ? 1.0 : 0.3; // strong downbeat, weaker 2 and 3
    if (beat % 3 === 0) kickFrames.push(f);
  }
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.equal(tempo.beatsPerBar, 3);
  assert.ok(Math.abs(tempo.barPeriodMs - tau / rate * 1000 * 3) < 5);
});

test('a three-accent intro does not set the meter of a whole four-beat song', () => {
  const rate = 80;
  const O = new Float32Array(rate * 120);
  const kicks = [];
  for (let f = 0, beat = 0; f < O.length; f += rate / 2, beat++) {
    const accent = beat % (f < 20 * rate ? 3 : 4) === 0;
    O[f] = accent ? 1 : 0.65;
    if (accent) kicks.push(f);
  }
  assert.equal(estimateTempo(O, rate, kicks).beatsPerBar, 4);
});

test('estimateTempo keeps the 4/4 default when the kick pattern does not clearly favor 3', () => {
  const rate = 86, bpm = 128, tau = Math.round((rate * 60) / bpm);
  const n = rate * 60;
  // Every beat carries a kick, equally -- nothing in the signal distinguishes
  // downbeat 3 from downbeat 4, so the safer, far more common default must win.
  const O = new Float32Array(n);
  const kickFrames = [];
  for (let f = 0; f < n; f += tau) { O[f] = 1; kickFrames.push(f); }
  const tempo = estimateTempo(O, rate, kickFrames);
  assert.equal(tempo.beatsPerBar, 4);
});

// ── Drift-aware bar grid ────────────────────────────────────────────
//
// AudioAdapter used to extrapolate ONE beatPeriodMs, taken from a single
// global autocorrelation search, across the entire song. A live or acoustic
// recording's tempo routinely drifts a little over its length; extrapolating
// a fixed period lets that drift accumulate LINEARLY with duration instead
// of bounding it to whatever one window drifted by.

/** A song whose true tempo rises linearly from `bpmLo` to `bpmHi` over its
 *  length, with an onset on every beat (matching real spectral-flux shape --
 *  not just downbeats, which the local correlation search is tuned for). */
function acceleratingBeatEnvelope(rate, durSec, bpmLo, bpmHi) {
  const n = rate * durSec;
  const O = new Float32Array(n);
  const trueBeatFrames = [];
  for (let f = 0; f < n;) {
    const bpm = bpmLo + (f / n) * (bpmHi - bpmLo);
    trueBeatFrames.push(f);
    O[Math.round(f)] = 1;
    f += (rate * 60) / bpm;
  }
  return { O, trueBeatFrames };
}

test('buildDriftAwareBarGrid tracks a real tempo drift far more closely than one fixed period would', () => {
  const rate = 86, durSec = 240, beatsPerBar = 4;
  const { O, trueBeatFrames } = acceleratingBeatEnvelope(rate, durSec, 120, 126); // 5% drift
  const trueBarMs = trueBeatFrames.filter((_, i) => i % beatsPerBar === 0).map((fr) => (fr / rate) * 1000);

  // The realistic failure mode: a single global correlation search locks onto
  // one tempo (here, the song's start) rather than tracking the drift.
  const globalTau = Math.round((rate * 60) / 120);
  const curve = estimateTempoCurve(O, rate, globalTau);
  const driftGrid = buildDriftAwareBarGrid(0, durSec * 1000, beatsPerBar, rate, curve, globalTau).map((b) => b.ms);

  const fixedGrid = [];
  for (let t = 0; t < durSec * 1000; t += ((globalTau / rate) * 1000) * beatsPerBar) fixedGrid.push(t);

  // By the second half of the song the drift has accumulated enough that a
  // fixed-period grid is off by more than a beat, while the drift-aware one
  // -- re-locking its local tempo read every window -- stays close.
  const k = Math.floor(trueBarMs.length * 0.75);
  const beatMs = (globalTau / rate) * 1000;
  assert.ok(Math.abs(fixedGrid[k] - trueBarMs[k]) > beatMs,
    'fixture should actually exercise real drift (fixed grid must be off by more than a beat)');
  assert.ok(Math.abs(driftGrid[k] - trueBarMs[k]) < Math.abs(fixedGrid[k] - trueBarMs[k]) / 4,
    `drift-aware bar ${k} at ${driftGrid[k]}ms should track true ${trueBarMs[k]}ms far more closely than the fixed grid's ${fixedGrid[k]}ms`);

  // And the fixed grid's accumulated error is bad enough it doesn't even
  // reach the true number of bars in the song -- the drift-aware one does.
  assert.ok(driftGrid.length >= trueBarMs.length - 1);
  assert.ok(fixedGrid.length < trueBarMs.length,
    'fixture should also demonstrate the fixed grid running short, which is the more visible half of this bug');
});

test('buildDriftAwareBarGrid falls back to the global tau where a window is not confident', () => {
  const rate = 86, globalTau = 43;
  // One high-confidence window, one all-silent (unreadable) window.
  const curve = [
    { startFrame: 0, tau: 40, confidence: 0.9 },
    { startFrame: 2000, tau: 999, confidence: 0.01 }, // an obviously-wrong lock a silent window could produce
  ];
  const grid = buildDriftAwareBarGrid(0, 60000, 4, rate, curve, globalTau);
  // No bar should ever be spaced by the untrustworthy window's absurd tau.
  for (let i = 1; i < grid.length; i++) {
    const gap = grid[i].ms - grid[i - 1].ms;
    assert.ok(gap < 5000, `bar gap ${gap}ms should never reflect the untrusted tau=999 segment`);
  }
});

// ── Sliding-median threshold, at the window edges ──────────────────
//
// medianAdaptiveThreshold used to re-copy and re-sort the whole ~87-element
// window from scratch on every one of a song's ~20000 analysis frames, three
// times over (rhythm onsets plus both pseudo-lanes) -- about 1.1s of pure
// allocation+sort on a 4-minute song. It's now a single sorted array updated
// incrementally (remove the frame leaving the window, insert the one
// entering it), which makes the two ends of the signal -- where the window
// is asymmetric (still growing on the left, or already clipped on the
// right) -- the part most likely to go wrong in a rewrite.

test('detectRhythmOnsets still finds an onset sitting at frame 1 (the window has barely started growing)', () => {
  // Frame 0 can never itself be an onset (positiveFlux leaves flux[0] = 0 by
  // construction, regardless of the median), so frame 1 is the earliest real
  // edge case for the sliding median's incremental seeding.
  const rate = 86;
  const n = rate * 4;
  const bands = silentBands(n);
  bands[0][1] = 0.9; bands[1][1] = 0.6; // a kick at the earliest reachable frame
  for (let f = 100; f < n; f += 90) { bands[0][f] = 0.9; bands[1][f] = 0.6; } // keep the median non-trivial
  const { onsets } = detectRhythmOnsets(bands, bands, rate, 1);
  assert.ok(onsets.some((o) => o.frame === 1), 'an onset at frame 1 must still be detected');
});

test('detectRhythmOnsets still finds an onset sitting at the last frame (the window has stopped growing)', () => {
  const rate = 86;
  const n = rate * 4;
  const bands = silentBands(n);
  for (let f = 0; f < n - 90; f += 90) { bands[0][f] = 0.9; bands[1][f] = 0.6; }
  bands[0][n - 1] = 0.9; bands[1][n - 1] = 0.6; // a kick at the very last frame
  const { onsets } = detectRhythmOnsets(bands, bands, rate, 1);
  assert.ok(onsets.some((o) => o.frame === n - 1), 'an onset at the final frame must still be detected');
});
