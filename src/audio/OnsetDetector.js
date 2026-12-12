// Per-band RMS envelopes, spectral-flux onset detection/classification, and
// BPM/phase estimation (spec §1.2.3-1.2.5). Pure numeric — operates on
// decoded AudioBuffers from the StemSeparator, no DOM/graphics dependency.
import { BANDS, ONSET_WEIGHTS } from './bands.js';
import { clamp } from '../utils/math.js';

const WIN = 1024, HOP = 512;
// How much more like the player's low template than their high template an
// onset must look before the learned split overrides the fixed one. A real
// margin, not a hair: near the boundary the built-in rule is the safer answer.
const PROFILE_DECIDE_MARGIN = 0.12;
const MEDIAN_HALF_WINDOW = 43; // ~+-0.5s at ~86 frames/s
const MIN_ONSET_GAP_MS = 60;
const LOCAL_MAX_WINDOW_MS = 30;

/** RMS envelope of one band-limited AudioBuffer, averaging channel power.
 *  Squaring before mixing preserves energy in out-of-phase stereo sources.
 *  Pulled out of computeBandEnvelopes so a caller processing stems one at a
 *  time (see AudioAdapter's streaming path) can compute each band's envelope
 *  and let the full-length buffer be released before rendering the next,
 *  rather than needing all of them decoded and resident at once purely to
 *  call one function. */
export function bandEnvelope(buf, numFrames) {
  const chans = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
  const env = new Float32Array(numFrames);
  for (let n = 0; n < numFrames; n++) {
    const start = n * HOP;
    const end = Math.min(start + WIN, buf.length);
    if (end <= start) break;
    let sum = 0;
    for (const channel of chans) {
      for (let k = start; k < end; k++) sum += channel[k] * channel[k];
    }
    env[n] = Math.sqrt(sum / ((end - start) * chans.length));
  }
  return env;
}

/** How many analysis frames a buffer of this length yields, and the frame
 *  rate that follows from it -- the one thing every per-band envelope call
 *  must agree on, whether computed all at once or streamed one band at a
 *  time. */
export function envelopeFrameCount(length, sampleRate) {
  return { numFrames: Math.max(1, Math.ceil((length - WIN) / HOP) + 1), rate: sampleRate / HOP };
}

/** Per-band RMS envelope at ~86 frames/s (44.1kHz/512) for every stem at once. */
export function computeBandEnvelopes(stemBuffers) {
  const sampleRate = stemBuffers[0].sampleRate;
  const { numFrames, rate } = envelopeFrameCount(stemBuffers[0].length, sampleRate);
  const raw = stemBuffers.map((buf) => bandEnvelope(buf, numFrames));
  return { rate, numFrames, raw, sampleRate };
}

/** Slow-release running-max AGC normalization (spec §1.2.3): attack instant, release tau=4s. */
export function normalizeBands(raw, rate, tau = 4) {
  const release = Math.exp(-1 / (rate * tau));
  return raw.map((env) => {
    const norm = new Float32Array(env.length);
    let m = 1e-6;
    for (let n = 0; n < env.length; n++) {
      m = Math.max(env[n], m * release);
      norm[n] = env[n] / Math.max(m, 1e-6);
    }
    return norm;
  });
}

/**
 * Per-band global loudness reference (95th percentile of the raw, un-AGC'd
 * envelope) -- the "how loud does this band actually get across the whole
 * song" scale that EnergyCurves needs. normalizeBands' running-max AGC
 * deliberately erases this (a quiet intro decays the follower down to its
 * own peak and reads full-scale; a loud chorus does the same and reads no
 * louder), which is exactly right for onset DETECTION (loud and quiet
 * passages must drive the flux detector identically) but wrong for
 * anything that's supposed to answer "how energetic is the song right
 * now" -- CalmDirector, HypeDirector, the section/biome schedule, the
 * mountain groove, etc. all want TRUE relative loudness.
 *
 * A band that's nearly silent all song (say, no content above 8kHz) would
 * otherwise have its noise floor's 95th percentile treated as "loud for
 * this band" and read full-scale on the faintest hiss; floored at 25% of
 * the loudest band's reference so a near-empty band can't claim more
 * relative gain than a quarter of what the song's dominant band earns.
 */
export function globalBandReferences(raw) {
  const p95s = raw.map((env) => {
    if (env.length === 0) return 1e-6;
    const sorted = Float32Array.from(env).sort();
    const idx = Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length));
    return Math.max(1e-6, sorted[idx]);
  });
  const maxP95 = Math.max(1e-6, ...p95s);
  return p95s.map((v) => Math.max(v, 0.25 * maxP95));
}

function positiveFlux(band) {
  const flux = new Float32Array(band.length);
  for (let i = 1; i < band.length; i++) flux[i] = Math.max(0, band[i] - band[i - 1]);
  return flux;
}

function weightedFluxSum(normBands, weights) {
  const n = normBands[0].length;
  const fluxes = normBands.map(positiveFlux);
  const O = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let b = 0; b < normBands.length; b++) s += weights[b] * fluxes[b][i];
    O[i] = s;
  }
  return O;
}

/**
 * A running median over a window that slides by exactly one element per
 * step, backed by one array kept sorted at all times. Each step removes the
 * value leaving the window and inserts the one entering it, each by binary
 * search + splice (O(log w) to locate, O(w) to shift) -- there is no reason
 * to re-copy and re-sort all ~87 elements of the window from scratch on
 * every one of a song's ~20000 analysis frames, three times over (rhythm
 * onsets plus both pseudo-lanes), which is what medianAdaptiveThreshold did.
 * The window is built incrementally (insert-only) for the first `halfWindow`
 * steps, then becomes slide (remove+insert) once it's full, matching the
 * asymmetric lo/hi clamping medianAdaptiveThreshold applies at both edges.
 */
class SlidingMedian {
  constructor() {
    this.sorted = [];
  }
  _indexOf(v) {
    // First index whose value is >= v (lower_bound) -- exact for insertion;
    // removal additionally trusts this points AT the value being removed,
    // which holds because every value ever inserted is removed at most once,
    // by the exact reference frame that added it.
    let lo = 0, hi = this.sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sorted[mid] < v) lo = mid + 1; else hi = mid;
    }
    return lo;
  }
  insert(v) {
    this.sorted.splice(this._indexOf(v), 0, v);
  }
  remove(v) {
    this.sorted.splice(this._indexOf(v), 1);
  }
  median() {
    return this.sorted[this.sorted.length >> 1];
  }
}

function medianAdaptiveThreshold(O, halfWindow, onsetThreshold) {
  const delta = 0.02 * onsetThreshold;
  const lambda = 1.6 * onsetThreshold;
  const n = O.length;
  const theta = new Float32Array(n);
  const sm = new SlidingMedian();
  // Seed the very first window ([0, halfWindow]) by insertion.
  for (let k = 0; k <= Math.min(halfWindow, n - 1); k++) sm.insert(O[k]);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - halfWindow), hi = Math.min(n - 1, i + halfWindow);
    if (i > 0) {
      // The window boundary that just moved past this step, relative to the
      // PREVIOUS i: an element leaves when its lo bound advanced past it, one
      // enters when this step's hi bound reaches a new index.
      const prevLo = Math.max(0, i - 1 - halfWindow);
      if (lo > prevLo) sm.remove(O[prevLo]);
      const prevHi = Math.min(n - 1, i - 1 + halfWindow);
      if (hi > prevHi) sm.insert(O[hi]);
    }
    theta[i] = delta + lambda * sm.median();
  }
  return theta;
}

function pickPeaks(O, theta, rate, minGapMs = MIN_ONSET_GAP_MS, localWindowMs = LOCAL_MAX_WINDOW_MS) {
  const n = O.length;
  const localWin = Math.max(1, Math.round((localWindowMs / 1000) * rate));
  const minGapFrames = (minGapMs / 1000) * rate;
  const onsets = [];
  let lastFrame = -Infinity;
  for (let i = 0; i < n; i++) {
    if (O[i] <= theta[i]) continue;
    let isLocalMax = true;
    for (let k = Math.max(0, i - localWin); k <= Math.min(n - 1, i + localWin); k++) {
      if (O[k] > O[i]) { isLocalMax = false; break; }
    }
    if (!isLocalMax) continue;
    if (i - lastFrame < minGapFrames) continue;
    onsets.push(i);
    lastFrame = i;
  }
  return onsets;
}

/**
 * @param {object|null} [profile] a GrooveFingerprint. Optional and null by
 *   default, so every existing caller classifies exactly as before. When
 *   supplied AND warm, the player's own low/high templates decide the split
 *   instead of the fixed shares.
 *
 * RHYTHM onsets classified into KICK/SNARE/HAT by band-energy dominance
 * (spec §1.2.4). Onset flux/threshold run on the AGC-normalized bands (loud
 * and quiet mixes drive the same detector identically), but "dominance"
 * must be judged on raw energy — per-band AGC deliberately erases each
 * band's absolute loudness, so a share computed from normalized values no
 * longer reflects true energy distribution (a mostly-silent band's noise
 * floor gets amplified to look as "loud" as a genuinely dominant one).
 */
export function detectRhythmOnsets(normBands, rawBands, rate, onsetThreshold = 1, profile = null) {
  const O = weightedFluxSum(normBands, ONSET_WEIGHTS);
  const theta = medianAdaptiveThreshold(O, MEDIAN_HALF_WINDOW, onsetThreshold);
  const frames = pickPeaks(O, theta, rate);

  const values = frames.map((i) => O[i]).sort((a, b) => a - b);
  const p95 = values.length ? Math.max(1e-6, values[Math.min(values.length - 1, Math.floor(0.95 * values.length))]) : 1;

  // The flux-based strength above (O[i]/p95) is deliberately AGC-relative --
  // it answers "how surprising was this onset against its OWN local
  // dynamic range", which is what makes detection work identically in a
  // whisper-quiet intro and a wall-of-sound chorus. But a jump's height and
  // the world's kick-driven flashes should also know the song's TRUE
  // loudness at that instant, or every onset (intro included) reads as a
  // full-strength hit. This blends in true relative loudness: a soft
  // section's kicks still register (never fully silenced -- floor 0.18x)
  // but a hard section's kicks earn their full punch on top.
  //
  // The floor used to sit at 0.5x, which meant a sharp accent inside a
  // genuinely quiet, tense passage (dense but soft orchestral writing --
  // the reported case, an "intense but subtle" section with no loud
  // moments at all) could still land Midio a half-height jump on flux
  // alone, reading as too energetic for music that's deliberately holding
  // back. Lower floor + heavier true-loudness weight keeps loud sections
  // at exactly the same punch (both terms agree there) while genuinely
  // quiet ones stay restrained.
  const refBands = globalBandReferences(rawBands);
  const refGlobalSum = refBands.reduce((a, b) => a + b, 0);

  const onsets = frames.map((i) => {
    let sum = 0;
    const e = new Array(rawBands.length);
    for (let b = 0; b < rawBands.length; b++) { e[b] = rawBands[b][i]; sum += e[b]; }
    // A sustained bass note can dominate the mix for a whole bar. Don't
    // promote every hi-hat over it to a kick. Compare the low end with its
    // two preceding hops, allowing one hop for the low-pass attack to
    // arrive after the click. Keep the timestamp on the click itself.
    const before = Math.max(0, i - 2);
    const after = Math.min(i + 1, rawBands[0].length - 1);
    const low = e[0] + e[1];
    const peak = Math.max(low, rawBands[0][after] + rawBands[1][after]);
    const rise = peak - 0.5 * (rawBands[0][before] + rawBands[1][before] +
      rawBands[0][i - 1] + rawBands[1][i - 1]);
    const lowShare = peak / Math.max(1e-9, sum - low + peak);
    let otherRise = 0;
    for (let b = 2; b < e.length; b++) {
      otherRise += Math.max(0, e[b] - 0.5 * (rawBands[b][before] + rawBands[b][i - 1]));
    }
    // Require ~2.5 dB of attack. A low transient can still cut through
    // sustained chords when it accounts for >60% of the new energy.
    const lowAttack = rise >= 0.25 * peak &&
      (lowShare > 0.45 || (lowShare > 0.15 && rise > 1.5 * otherRise));
    const highShare = sum > 0 ? (e[5] + e[6]) / sum : 0;
    let type, pitch, kick = false;
    // The player's own templates win where they've earned it. `score` returns
    // null until enough roled taps exist, so a cold profile leaves the fixed
    // thresholds below completely untouched -- and even once warm, its say
    // scales with sample count, so nothing lurches mid-song. The fixed rule is
    // one set of numbers for every genre and every listener; what a drum'n'bass
    // track calls a kick and what a folk record does are not the same event.
    const learned = profile ? profile.score(e) : null;
    const margin = learned
      ? (learned.low * learned.lowStrength) - (learned.high * learned.highStrength)
      : 0;
    if (learned && Math.abs(margin) > PROFILE_DECIDE_MARGIN) {
      if (margin > 0) { type = 'KICK'; pitch = 36; kick = true; }
      else { type = 'HAT'; pitch = 42; }
    } else if (lowAttack) { type = 'KICK'; pitch = 36; kick = true; }
    else if (highShare > 0.40) { type = 'HAT'; pitch = 42; }
    else { type = 'SNARE'; pitch = 38; }
    const trueLoudness = refGlobalSum > 1e-9 ? clamp(sum / refGlobalSum, 0, 1) : 0;
    const vel = clamp((O[i] / p95) * (0.18 + 0.82 * trueLoudness), 0, 1);
    return { frame: i, tMs: (i / rate) * 1000, type, pitch, kick, vel };
  });

  return { O, onsets };
}

/** r-hat(tau) for an arbitrary lag, used both inside the search window and for harmonic disambiguation. */
function correlationAt(Obar, r0, tau) {
  const n = Obar.length;
  if (tau < 1 || tau >= n) return -1;
  let r = 0;
  for (let i = 0; i + tau < n; i++) r += Obar[i] * Obar[i + tau];
  return r / r0;
}

function correlationPeak(signal, energy, nearLag, radius) {
  const from = Math.max(1, Math.round(nearLag) - radius);
  const to = Math.min(signal.length - 1, Math.round(nearLag) + radius);
  let lag = nearLag, center = -1;
  for (let i = from; i <= to; i++) {
    const value = correlationAt(signal, energy, i);
    if (value > center) { center = value; lag = i; }
  }
  if (center <= 0) return { lag, score: center };
  const left = Math.max(0, correlationAt(signal, energy, lag - 1));
  const right = Math.max(0, correlationAt(signal, energy, lag + 1));
  return { lag: lag + (right - left) / (left + center + right), score: center + 0.5 * (left + right) };
}

/** Rounded event times split each correlation peak between adjacent bins.
 *  Use their centroid, then use recurring peaks farther apart to average
 *  out the remaining rounding error in the base period. */
function refineBeatLag(signal, energy, integerLag) {
  const first = correlationPeak(signal, energy, integerLag, 0);
  if (first.score < 0.2) return { ...first, lag: integerLag };
  let lagSum = first.lag * first.score, weight = first.score;
  for (let beats = 2; beats <= 4; beats++) {
    const peak = correlationPeak(signal, energy, integerLag * beats, Math.ceil(beats / 2));
    if (peak.score < first.score * 0.65) continue;
    lagSum += peak.score * peak.lag;
    weight += peak.score * beats;
  }
  return { lag: lagSum / weight, score: first.score };
}

function strongestBeatPhase(O, kickFrames, tau, start, end) {
  const bins = Math.max(1, Math.round(tau));
  const histogram = new Float64Array(bins);
  const add = (frame, weight) => {
    const bin = ((frame % tau) * bins) / tau;
    const lo = Math.floor(bin);
    const fraction = bin - lo;
    histogram[lo % bins] += weight * (1 - fraction);
    histogram[(lo + 1) % bins] += weight * fraction;
  };
  for (let i = start; i < end; i++) add(i, O[i]);
  for (const kick of kickFrames) if (kick >= start && kick < end) add(kick, O[kick]);
  let best = 0;
  for (let i = 1; i < bins; i++) if (histogram[i] > histogram[best]) best = i;
  const left = histogram[(best + bins - 1) % bins], right = histogram[(best + 1) % bins];
  const sum = left + histogram[best] + right;
  const phase = sum > 0 ? (best + (right - left) / sum) * tau / bins : 0;
  if (Math.abs(phase) < 0.5 || tau - phase < 0.5) return 0;
  return (phase + tau) % tau;
}

/** A clear pulse on both halves of a slower candidate is evidence for the
 *  faster tempo, even when kicks only land on one half. */
function pairedPulseStrength(O, kickFrames, tau, rate) {
  const end = Math.min(O.length, Math.round(20 * rate));
  const phase = strongestBeatPhase(O, kickFrames, tau, 0, end);
  const radius = Math.max(1, Math.round(0.025 * rate));
  const strength = [0, 0], counts = [0, 0];
  for (let beat = 0; phase + beat * tau < end; beat++) {
    const center = Math.round(phase + beat * tau);
    let peak = 0;
    for (let i = Math.max(0, center - radius); i < Math.min(end, center + radius + 1); i++) {
      peak = Math.max(peak, O[i]);
    }
    strength[beat % 2] += peak;
    counts[beat % 2]++;
  }
  if (Math.min(...counts) < 4) return 0;
  const even = strength[0] / counts[0], odd = strength[1] / counts[1];
  return Math.min(even, odd) / Math.max(1e-9, even, odd);
}

/** BPM autocorrelation + harmonic disambiguation + phase/downbeat alignment (spec §1.2.5). */
export function estimateTempo(O, rate, kickFrames) {
  const n = O.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += O[i];
  mean /= Math.max(1, n);
  const Obar = new Float32Array(n);
  for (let i = 0; i < n; i++) Obar[i] = O[i] - mean;

  let r0 = 0;
  for (let i = 0; i < n; i++) r0 += Obar[i] * Obar[i];
  r0 = Math.max(r0, 1e-9);

  const tauMin = Math.max(1, Math.round(rate * 60 / 200));
  const tauMax = Math.max(tauMin, Math.round(rate));

  const correlations = new Float64Array(tauMax - tauMin + 3);
  for (let tau = tauMin - 1; tau <= tauMax + 1; tau++) {
    correlations[tau - tauMin + 1] = correlationAt(Obar, r0, tau);
  }
  let bestTau = clamp(Math.round(rate / 2), tauMin, tauMax), bestScore = 0;
  for (let tau = tauMin; tau <= tauMax; tau++) {
    const i = tau - tauMin + 1;
    const rHat = correlations[i] + 0.5 * (Math.max(0, correlations[i - 1]) + Math.max(0, correlations[i + 1]));
    const bpm = (60 * rate) / tau;
    const logRatio = Math.log2(bpm / 120);
    const prior = Math.exp(-(logRatio * logRatio) / (2 * 0.7 * 0.7));
    const score = rHat * prior;
    if (score > bestScore) { bestScore = score; bestTau = tau; }
  }

  // A faster grid needs a substantial pulse on both halves of the slower
  // one. A strong and consistently alternating pulse suggests subdivisions
  // when the slower candidate is better supported by the autocorrelation.
  const primary = refineBeatLag(Obar, r0, bestTau);
  let chosen = primary;
  if (primary.score >= 0.25) {
    const half = Math.round(primary.lag / 2);
    const twice = Math.round(primary.lag * 2);
    if (half >= tauMin) {
      const faster = refineBeatLag(Obar, r0, half);
      if (faster.score >= Math.max(0.25, 0.65 * primary.score) &&
          pairedPulseStrength(O, kickFrames, faster.lag, rate) >= 0.6) {
        chosen = faster;
      }
    }
    if (chosen === primary && twice <= tauMax) {
      const slower = refineBeatLag(Obar, r0, twice);
      if (slower.score >= 1.15 * primary.score && pairedPulseStrength(O, kickFrames, primary.lag, rate) < 0.4) {
        chosen = slower;
      }
    }
  }

  const tauFinal = clamp(chosen.lag, rate * 60 / 200, rate);
  const rHatFinal = chosen.score;
  const beatPeriodMs = (tauFinal / rate) * 1000;
  const bpm = 60000 / beatPeriodMs;

  // A local period keeps tempo changes farther into the song from smearing
  // the opening phase. Skip past a silent or unmetered intro if needed.
  const curve = estimateTempoCurve(O, rate, tauFinal);
  // Retain each reliable window's *phase* as well as its period. Integrating
  // even a good period estimate can walk half a beat away from a steady
  // recording over six minutes. A phase measurement is most accurate at
  // its window midpoint and lets the bar clock lock back to real attacks.
  for (let i = 0; i < curve.length; i++) {
    const seg = curve[i];
    if (seg.confidence < 0.25) continue;
    const end = curve[i + 1]?.startFrame ?? n;
    if (end - seg.startFrame < 8 * seg.tau) continue;
    seg.phaseFrame = strongestBeatPhase(O, kickFrames, seg.tau, seg.startFrame, end);
    seg.centerFrame = (seg.startFrame + end) / 2;
  }
  const phaseIndex = Math.max(0, curve.findIndex((seg) => seg.confidence >= 0.25));
  const phaseStart = curve[phaseIndex].startFrame;
  const phaseEnd = curve[phaseIndex + 1]?.startFrame ?? n;
  const phaseTau = curve[phaseIndex].confidence >= 0.25 ? curve[phaseIndex].tau : tauFinal;
  const phiStar = curve[phaseIndex].phaseFrame ?? strongestBeatPhase(O, kickFrames, phaseTau, phaseStart, phaseEnd);

  // Downbeat: for a candidate beats/bar count, pick which beat-phase holds
  // the most kick energy PER PHASE ON AVERAGE (not summed) -- summed would
  // systematically favor whichever candidate happens to sample fewer, larger
  // groups over the same span, which has nothing to do with where the actual
  // downbeat falls.
  // Use the full recording's pulse train. A shuffle or a three-accent
  // figure in the opening window alone can otherwise turn a 4/4 song
  // into a waltz. A grid of one beat per entry has no meter assumption.
  const pulses = buildDriftAwareBarGrid(phiStar * 1000 / rate, n * 1000 / rate, 1, rate, curve, tauFinal);
  const kickByBeat = new Float32Array(pulses.length);
  const tolerance = Math.max(1, Math.min(phaseTau * 0.15, 0.045 * rate));
  let pulse = 0;
  for (const kf of kickFrames) {
    const ms = kf * 1000 / rate;
    while (pulse + 1 < pulses.length && ms > (pulses[pulse].ms + pulses[pulse + 1].ms) / 2) pulse++;
    if (pulses.length && Math.abs(ms - pulses[pulse].ms) <= tolerance * 1000 / rate) {
      kickByBeat[pulse] = Math.max(kickByBeat[pulse], O[kf]);
    }
  }
  const pickDownbeat = (beatsPerBar) => {
    const sums = new Float64Array(beatsPerBar), counts = new Uint32Array(beatsPerBar);
    for (let beat = 0; beat < kickByBeat.length; beat++) {
      sums[beat % beatsPerBar] += kickByBeat[beat];
      counts[beat % beatsPerBar]++;
    }
    let mStar = 0, mScore = -Infinity;
    for (let m = 0; m < beatsPerBar; m++) {
      const mean = counts[m] > 0 ? sums[m] / counts[m] : 0;
      if (mean > mScore) { mScore = mean; mStar = m; }
    }
    return { mStar, mScore };
  };

  // Meter: 4/4 is the default engineered into every downstream consumer
  // (StructureAnalyzer's checkerboard kernel, BattleDirector's per-bar step
  // count, the demo timeline) and by far the more common case, so 3/4 must
  // win by a real margin to override it -- the same "a real margin, not a
  // hair" discipline PROFILE_DECIDE_MARGIN applies to the kick/hat split
  // above. Without this, a 4/4 song whose downbeat kick happens to line up
  // no better than chance across the 4 phases can spuriously read as a
  // waltz. Trying only {3, 4}: compound/asymmetric meters (6/8, 5/4, 7/8)
  // are real but rare enough in this app's music that guessing among them
  // from kick energy alone would cost more false positives than it's worth.
  const METER_MARGIN = 1.15;
  const meter4 = pickDownbeat(4);
  let beatsPerBar = 4, mStar = meter4.mStar;
  if (kickFrames.length > 0) {
    const meter3 = pickDownbeat(3);
    if (meter3.mScore > meter4.mScore * METER_MARGIN) { beatsPerBar = 3; mStar = meter3.mStar; }
  }

  const downbeatFrame = phiStar + mStar * phaseTau;

  return {
    bpm,
    beatPeriodMs,
    confidence: clamp(rHatFinal, 0, 1),
    freeTime: rHatFinal < 0.25,
    beatsPerBar,
    barPeriodMs: beatPeriodMs * beatsPerBar,
    firstBarMs: (downbeatFrame / rate) * 1000,
    tau: tauFinal,
    curve,
  };
}

/**
 * Re-estimate the beat period in a sequence of windows, each restricted to a
 * narrow search range around the globally estimated period -- a bounded
 * "how much did the tempo drift, locally" rather than a fresh global search
 * (which would be free to lock onto an unrelated harmonic in a quiet or
 * sparse window). Each window re-demeans itself rather than reusing the
 * whole-song mean, so a window's own local dynamics decide its own read.
 *
 * @returns {{startFrame: number, tau: number, confidence: number}[]} one
 *   segment per window, covering [0, O.length). `confidence` is the local
 *   autocorrelation score at that segment's chosen tau, in [0,1] -- a caller
 *   walking the bar grid should fall back to the global tau wherever this is
 *   too low to trust (near-silence, a fill with no clear pulse).
 */
export function estimateTempoCurve(O, rate, globalTau, { windowSec = 20, driftTolerance = 0.12 } = {}) {
  const n = O.length;
  const windowFrames = Math.max(Math.ceil(globalTau * 8), Math.round(windowSec * rate));
  const tauLo = Math.max(1, Math.round(globalTau * (1 - driftTolerance)));
  const tauHi = Math.max(tauLo + 1, Math.round(globalTau * (1 + driftTolerance)));
  const segments = [];
  for (let start = 0; start < n; start += windowFrames) {
    const end = Math.min(n, start + windowFrames);
    const slice = O.subarray(start, end);
    let mean = 0;
    for (let i = 0; i < slice.length; i++) mean += slice[i];
    mean /= Math.max(1, slice.length);
    const bar = new Float32Array(slice.length);
    for (let i = 0; i < slice.length; i++) bar[i] = slice[i] - mean;
    let r0 = 0;
    for (let i = 0; i < bar.length; i++) r0 += bar[i] * bar[i];
    r0 = Math.max(r0, 1e-9);
    let bestTau = Math.round(globalTau), bestScore = -Infinity;
    let left = correlationAt(bar, r0, tauLo - 1);
    let center = correlationAt(bar, r0, tauLo);
    for (let tau = tauLo; tau <= tauHi && tau < bar.length; tau++) {
      const right = correlationAt(bar, r0, tau + 1);
      const score = center + 0.5 * (Math.max(0, left) + Math.max(0, right));
      if (score > bestScore) { bestScore = score; bestTau = tau; }
      left = center;
      center = right;
    }
    const peak = refineBeatLag(bar, r0, bestTau);
    segments.push({ startFrame: start, tau: peak.score >= 0.2 ? peak.lag : globalTau, confidence: clamp(peak.score, 0, 1) });
  }
  return segments.length ? segments : [{ startFrame: 0, tau: globalTau, confidence: 0 }];
}

/**
 * Walk the bar grid forward from `firstBarMs` using each window's LOCALLY
 * re-estimated beat period (estimateTempoCurve) instead of one period
 * extrapolated across the whole song -- bounding drift error to at most one
 * window's worth instead of letting it accumulate linearly to the end of the
 * track. A 0.4% real-world tempo drift, entirely plausible in a live or
 * acoustic recording, already puts a fixed-period grid half a beat off by
 * the four-minute mark at 120 BPM; StructureAnalyzer's checkerboard kernel
 * and every PAD chord window both trust bar boundaries to be where they say.
 * Falls back to `globalTau` wherever a window's local read is not confident
 * enough to trust (near-silence, a fill with no clear pulse).
 */
export function buildDriftAwareBarGrid(firstBarMs, durationMs, beatsPerBar, rate, curve, globalTau, confidenceFloor = 0.2) {
  const barGrid = [];
  let t = firstBarMs, bar = 0, segIdx = 0;
  while (t < durationMs) {
    barGrid.push({ tick: bar * 4, ms: t, numerator: beatsPerBar, denominator: 4 });
    const frame = (t / 1000) * rate;
    while (segIdx + 1 < curve.length && curve[segIdx + 1].startFrame <= frame) segIdx++;
    const seg = curve[segIdx];
    const tau = seg && seg.confidence >= confidenceFloor ? seg.tau : globalTau;
    t += ((tau / rate) * 1000) * beatsPerBar;
    bar++;
  }
  // Compare each measured pulse to the nearest predicted bar, unwrapping
  // around the last correction to keep the downbeat count intact. Reject
  // isolated offbeat locks and distribute corrections across whole windows
  // rather than making one exceptionally short or long bar at every seam.
  const anchors = [{ ms: firstBarMs, offset: 0 }];
  let index = 0;
  for (const seg of curve) {
    if (!Number.isFinite(seg.phaseFrame) || seg.confidence < confidenceFloor) continue;
    const centerMs = seg.centerFrame * 1000 / rate;
    while (index + 1 < barGrid.length && (barGrid[index].ms + barGrid[index + 1].ms) / 2 < centerMs) index++;
    const ms = barGrid[index]?.ms;
    const prev = anchors.at(-1);
    const period = seg.tau * 1000 / rate;
    if (!(ms - prev.ms >= 2 * period)) continue;
    const delta = seg.phaseFrame * 1000 / rate - (ms + prev.offset);
    const phaseError = delta - Math.round(delta / period) * period;
    if (Math.abs(phaseError) > 0.32 * period) continue;
    anchors.push({ ms, offset: prev.offset + phaseError });
  }
  if (anchors.length > 1) {
    let next = 1;
    for (const bar of barGrid) {
      while (next < anchors.length - 1 && bar.ms > anchors[next].ms) next++;
      const a = anchors[next - 1], b = anchors[next];
      const u = Math.min(1, (bar.ms - a.ms) / (b.ms - a.ms));
      bar.ms += a.offset + (b.offset - a.offset) * u;
    }
    while (barGrid.at(-1)?.ms >= durationMs) barGrid.pop();
  }
  return barGrid;
}

/** The mean of a subset of band envelopes -- shared by extractPseudoLane's
 *  onset picking and the adapter's sustain estimation, so both walk the
 *  exact same curve. */
export function mixBandEnvelopes(normBands, bandIndices) {
  const mix = new Float32Array(normBands[0].length);
  for (const b of bandIndices) for (let i = 0; i < mix.length; i++) mix[i] += normBands[b][i] / bandIndices.length;
  return mix;
}

/**
 * MIDI-like note duration from an envelope: walk forward from the onset
 * frame while the energy stays above a fraction of its local peak. Gives
 * audio notes real sustain lengths (feeding the composer strip's icon
 * spans and Midasus's phrasing) instead of one fixed durMs for every note.
 */
export function estimateSustainMs(env, rate, frame, { floorRatio = 0.35, minMs = 120, maxMs = 1600 } = {}) {
  const peakHold = Math.min(env.length - 1, frame + Math.round(rate * 0.08));
  let peak = 0;
  for (let i = frame; i <= peakHold; i++) if (env[i] > peak) peak = env[i];
  if (peak < 1e-6) return minMs;
  const floor = peak * floorRatio;
  let end = frame;
  const maxFrames = Math.round((maxMs / 1000) * rate);
  while (end < env.length - 1 && end - frame < maxFrames && env[end] > floor) end++;
  return clamp(((end - frame) / rate) * 1000, minMs, maxMs);
}

/** Pseudo-melody/bass lanes from sustained band energy (spec §1.2.4 final
 *  paragraph). Each event carries its analysis `frame` so the adapter can
 *  refine pitch/duration against the true spectrum (see PitchTracker) --
 *  the band-centroid pitch here is only the fallback for moments the
 *  spectral tracker finds no tonal content in. */
export function extractPseudoLane(normBands, rate, { bandIndices, pitchLo, pitchHi, role, onsetThreshold = 1 }) {
  const mix = mixBandEnvelopes(normBands, bandIndices);

  const flux = positiveFlux(mix);
  const theta = medianAdaptiveThreshold(flux, MEDIAN_HALF_WINDOW, onsetThreshold);
  const frames = pickPeaks(flux, theta, rate, 120, 40);

  const values = frames.map((i) => flux[i]).sort((a, b) => a - b);
  const p95 = values.length ? Math.max(1e-6, values[Math.min(values.length - 1, Math.floor(0.95 * values.length))]) : 1;

  return frames.map((i) => {
    let num = 0, den = 0;
    for (let k = 0; k < bandIndices.length; k++) {
      const e = normBands[bandIndices[k]][i];
      num += k * e;
      den += e;
    }
    const centroid = den > 0 ? num / den / Math.max(1, bandIndices.length - 1) : 0.5;
    const pitch = Math.round(pitchLo + (pitchHi - pitchLo) * clamp(centroid, 0, 1));
    return { tMs: (i / rate) * 1000, pitch, vel: clamp(flux[i] / p95, 0, 1), role, frame: i };
  });
}
