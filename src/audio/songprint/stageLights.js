import { clamp, clamp01, lerp, smoothstep } from '../../utils/math.js';

// Three adjacent Songprint tone bands per facet. These cues stay at FFT
// resolution so a short chord can open a fan between two weather slices.
export const FACETS = 8;
export const BANDS_PER_FACET = 3;

export function scoreStageLights({ toneE, framePower, frameSpread, balance, songPower, stepSec, firstSec }) {
  const frames = framePower.length;
  const energy = new Float32Array(frames * FACETS);
  const level = new Float32Array(frames);
  const drive = new Float32Array(frames);
  const active = [];
  const bands = FACETS * BANDS_PER_FACET;
  const follow = 1 - Math.exp(-stepSec / 0.45);
  let lead = 0;
  for (let f = 0; f < frames; f++) {
    const db = 10 * Math.log10(1e-12 + framePower[f] / songPower);
    level[f] = smoothstep(-30, -7, db) * (0.65 + 0.35 * smoothstep(-9, 4, db));
    let total = 0, moment = 0, logSum = 0;
    for (let b = 0; b < bands; b++) {
      const power = toneE[f * bands + b];
      energy[f * FACETS + Math.floor(b / BANDS_PER_FACET)] += power;
      const mag = Math.sqrt(power);
      if (mag > 0) {
        total += mag;
        moment += b * mag;
        logSum += mag * Math.log(mag);
      }
    }
    for (let j = f * FACETS; j < (f + 1) * FACETS; j++) {
      // Keep quiet leakage from sending a facet hard left or right.
      balance[j] = clamp(balance[j] / Math.max(energy[j], 0.003 * framePower[f], 1e-20), -1, 1);
      energy[j] = smoothstep(-31, 1, 10 * Math.log10(1e-12 + energy[j] / songPower));
    }
    if (level[f] > 0 && total > 0) {
      // Counterform's complexity/width/brightness drive, normalized to
      // this analyzer's logarithmic frequency axis. Hold through rests.
      const entropy = (Math.log(total) - logSum / total) / Math.log(bands);
      const centroid = moment / ((bands - 1) * total);
      const target = 0.46 * entropy + 0.32 * frameSpread[f] + 0.22 * centroid;
      lead = active.length ? lerp(lead, target, follow) : target;
      active.push(lead);
    }
    drive[f] = lead;
  }

  // The two handoffs straddle the middle third of active music. A minimum
  // span keeps tiny fluctuations on sustained tones from taking over.
  active.sort((a, b) => a - b);
  const low = active[Math.floor(active.length / 3)] ?? 0;
  const high = active[Math.floor(active.length * 2 / 3)] ?? 0;
  const center = (low + high) / 2;
  const span = Math.max(0.045, high - low);
  for (let f = 0; f < frames; f++) drive[f] = clamp01(0.5 + (drive[f] - center) / (2 * span));
  return { stepSec, firstSec, drive, level, energy, balance };
}

// Sample on the heard song clock. No running timers or seek warmup.
export function sampleStageLights(track, localSec, gain) {
  if (!track) return null;
  const { stepSec, firstSec, drive, level, energy, balance } = track;
  const pos = clamp((localSec - firstSec) / stepSec, 0, drive.length - 1);
  const a = Math.floor(pos), b = Math.min(a + 1, drive.length - 1);
  const t = pos - a;
  const x = lerp(drive[a], drive[b], t);
  const enter = smoothstep(0, 0.5, x);
  const exit = smoothstep(0.5, 1, x);
  const bands = [], pans = [], echoes = [];
  for (let i = 0; i < FACETS; i++) {
    const lo = a * FACETS + i, hi = b * FACETS + i;
    bands.push(lerp(energy[lo], energy[hi], t));
    pans.push(lerp(balance[lo], balance[hi], t));
    const lag = 3 * FACETS;
    echoes.push(lerp(energy[Math.max(i, lo - lag)], energy[Math.max(i, hi - lag)], t));
  }
  return {
    level: gain * lerp(level[a], level[b], t),
    arch: 1 - enter, beams: enter - exit, wings: exit,
    bands, pans, echoes,
  };
}
