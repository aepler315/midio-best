// Adapter: decoded AudioBuffer -> unified NoteEvent[] timeline + bar grid +
// continuous EnergyCurves (spec §1.2). Produces the exact same shapes the
// MIDI adapter does, so the two inputs are indistinguishable downstream.
//
// The parity pass: melody/bass events carry REAL pitches (FFT peak
// tracking + bass periodicity, see PitchTracker.js) and real sustain
// lengths, and sustained harmony is emitted as per-bar PAD chord events --
// so every pitch consumer (Midasus's vertical dance, Broshi's hop heights,
// VibeDirector's valence/tonic, KeyDirector's key changes, the biome
// fingerprint's dominant-class hue) behaves the same as it does on MIDI.
// The adapter also returns an `analysis` fingerprint (chroma, tonality,
// brightness, dynamic range, stereo width) for the custom-biome importer.
import { separateStemsSequential } from './StemSeparator.js';
import { BANDS } from './bands.js';
import {
  bandEnvelope, envelopeFrameCount, normalizeBands, detectRhythmOnsets, estimateTempo,
  extractPseudoLane, mixBandEnvelopes, estimateSustainMs, globalBandReferences,
  buildDriftAwareBarGrid,
} from './OnsetDetector.js';
import {
  computePitchFeatures, chromaHistogram, melodyPitchAt, estimateBassPitchAt,
  tonalityFrom, meanBrightness, brightnessAt, windowChroma,
} from './PitchTracker.js';
import { EnergyCurves } from './EnergyCurves.js';
import { analyzeStructure } from './StructureAnalyzer.js';
import { MIN_SECTION_CUT_GAP_MS, sectionCutBudget } from './sectionBudget.js';
import { Role, makeNoteEvent, sortNoteEvents } from '../core/NoteEvent.js';
import { Lane, melodyLaneForNote, laneForStemName, delegateByStemActivity } from '../core/Casting.js';
import { clamp01 } from '../utils/math.js';

/** Mono mixdown of an AudioBuffer's channels into one Float32Array. */
export function mixToMono(audioBuffer) {
  const n = audioBuffer.length;
  const chans = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) chans.push(audioBuffer.getChannelData(c));
  if (chans.length === 1) return chans[0];
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const ch of chans) s += ch[i];
    mono[i] = s / chans.length;
  }
  return mono;
}

/** Use a real channel when the mono sum would erase most of the signal. */
function analysisMono(buffer, copy = false) {
  const mono = mixToMono(buffer);
  if (buffer.numberOfChannels === 1) return copy ? mono.slice() : mono;
  const stride = Math.max(1, Math.floor(mono.length / 100000));
  let mixedPower = 0;
  for (let i = 0; i < mono.length; i += stride) mixedPower += mono[i] ** 2;
  let loudest = null;
  let maxPower = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    let power = 0;
    for (let i = 0; i < channel.length; i += stride) power += channel[i] ** 2;
    if (power > maxPower) { maxPower = power; loudest = channel; }
  }
  if (mixedPower >= maxPower / 16) return mono;
  return copy ? loudest.slice() : loudest;
}

/** Stereo width 0..1 from L/R decorrelation (0 = mono, 1 = fully decorrelated). */
function stereoWidth(audioBuffer) {
  if (audioBuffer.numberOfChannels < 2) return 0;
  const L = audioBuffer.getChannelData(0), R = audioBuffer.getChannelData(1);
  const stride = Math.max(1, Math.floor(audioBuffer.length / 200000)); // cap the work on long files
  let sLR = 0, sLL = 0, sRR = 0;
  for (let i = 0; i < audioBuffer.length; i += stride) {
    sLR += L[i] * R[i]; sLL += L[i] * L[i]; sRR += R[i] * R[i];
  }
  const denom = Math.sqrt(sLL * sRR);
  if (denom < 1e-9) return 0;
  return clamp01(1 - sLR / denom);
}

/** Dynamic range 0..1 from loudness-envelope percentiles: how far the
 *  quiet passages sit below the loud ones (compressed wall-of-sound -> 0). */
function dynamicRange(rawBands) {
  const n = rawBands[0].length;
  const loud = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const b of rawBands) s += b[i];
    loud[i] = s;
  }
  const sorted = Array.from(loud).sort((a, b) => a - b);
  const p = (q) => sorted[Math.min(n - 1, Math.floor(q * n))];
  const hi = p(0.90);
  if (hi < 1e-9) return 0;
  return clamp01(1 - p(0.25) / hi);
}

/** Coarse loudness-over-time of one decoded buffer: mean |sample| per
 *  analysis frame. Cheap (single pass) -- this is the stem-vote's ballot. */
export function activityEnvelope(mono, sampleRate, rate = 86) {
  const hop = Math.max(1, Math.round(sampleRate / rate));
  const n = Math.max(1, Math.ceil(mono.length / hop));
  const env = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const from = f * hop, to = Math.min(mono.length, from + hop);
    let s = 0;
    for (let i = from; i < to; i++) s += Math.abs(mono[i]);
    env[f] = to > from ? s / (to - from) : 0;
  }
  return env;
}

/** Apply the current upload's casting without changing the cached mix analysis. */
export function castAudioStems(data, userStems) {
  if (!userStems || userStems.length < 2) return data;
  const rate = data.energyCurves.rateHz;
  const voters = userStems.map(({ name, buffer }) => ({
    name,
    lane: laneForStemName(name),
    env: activityEnvelope(analysisMono(buffer), buffer.sampleRate, rate),
  }));
  const timeline = data.timeline.map((event) => ({ ...event }));
  delegateByStemActivity(timeline, voters, rate);
  return { ...data, timeline, stems: voters.map(({ name, lane }) => ({ name, lane })) };
}

/**
 * @param {AudioBuffer} audioBuffer  the full mix (when the user dropped
 *   separate stems, main.js sums them into one buffer first -- the mix is
 *   the master clock and the analysis subject either way)
 * @param {Array<{name: string, buffer: AudioBuffer}>} [opts.userStems]
 *   the individual stem files as dropped, when there were several: their
 *   FILENAMES cast the characters (Casting.laneForStemName) and their
 *   per-moment loudness decides which stem owns each melodic/bass note.
 */
export async function audioToTimeline(audioBuffer, { onProgress = null, userStems = null, groove = null, signal } = {}) {
  signal?.throwIfAborted();
  // Stream the 7 bands one at a time rather than holding all of them fully
  // decoded at once (~565MB for a 4-minute 44.1kHz song, held simultaneously
  // by the old separateStems+computeBandEnvelopes pairing) -- everything
  // past this point needs only each band's compact envelope, not the raw
  // audio. The one exception is the BASS band, whose actual samples feed
  // estimateBassPitchAt's period search later; that one buffer's mono
  // mixdown is kept, every other band's buffer is released as soon as its
  // envelope is extracted.
  const { length, sampleRate } = audioBuffer;
  const { numFrames, rate } = envelopeFrameCount(length, sampleRate);
  let bassMono = null;
  const raw = new Array(BANDS.length);
  await separateStemsSequential(audioBuffer, (i, buf) => {
    raw[i] = bandEnvelope(buf, numFrames);
    if (i === 1) bassMono = analysisMono(buf, true);
  }, (progress) => onProgress?.({ phase: 'separate', progress }), { signal, phaseCoherent: false });
  signal?.throwIfAborted();

  const prepared = {
    raw, rate, sampleRate, bassMono, mono: analysisMono(audioBuffer, true),
    durationMs: length / sampleRate * 1000, width: stereoWidth(audioBuffer),
  };

  let worker = null;
  if (typeof Worker === 'function' && (!groove || typeof groove.toJSON === 'function')) {
    try { worker = new Worker(
      typeof __TIMELINE_WORKER__ !== 'undefined' ? __TIMELINE_WORKER__ : new URL('./timeline-worker.js', import.meta.url),
      { type: 'module' },
    ); }
    catch { /* Module workers can be blocked by the host. */ }
  }
  const data = worker
    ? await analyzeInWorker(worker, prepared, groove, onProgress, signal)
    : analyzePreparedAudio(prepared, groove, onProgress);
  signal?.throwIfAborted();
  const result = castAudioStems(data, userStems);
  onProgress?.({ phase: 'done', progress: 1 });
  return result;
}

function analyzeInWorker(worker, prepared, groove, onProgress, signal) {
  return new Promise((resolve, reject) => {
    let started = false;
    const cleanup = () => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const fail = (error) => { cleanup(); reject(error); };
    const abort = () => fail(signal.reason);
    const handleWorkerFailure = (error) => {
      if (started || signal?.aborted) { fail(error); return; }
      // The worker never accepted the PCM, so local analysis can still use it.
      cleanup();
      try { resolve(analyzePreparedAudio(prepared, groove, onProgress)); }
      catch (err) { reject(err); }
    };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data: { ready, result, progress, error } }) => {
      try {
        if (ready) {
          const { mono, bassMono, raw } = prepared;
          const owned = [mono, bassMono, ...raw];
          worker.postMessage({ prepared, groove: groove?.toJSON() }, owned.map((array) => array.buffer));
          started = true;
          return;
        }
        if (progress) { onProgress?.(progress); return; }
        if (error) { fail(new Error(error)); return; }
        // Structured clone preserves the curve data but drops class methods.
        Object.setPrototypeOf(result.energyCurves, EnergyCurves.prototype);
        cleanup();
        resolve(result);
      } catch (err) { handleWorkerFailure(err); }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      handleWorkerFailure(new Error(event.message || 'Audio analysis worker failed'));
    };
    worker.onmessageerror = () => handleWorkerFailure(new Error('Could not read the audio analysis'));
  });
}

/** Convert compact band envelopes and owned PCM into the playback timeline. */
export function analyzePreparedAudio({ raw, rate, sampleRate, bassMono, mono, durationMs, width }, groove, onProgress) {
  onProgress?.({ phase: 'analyze', progress: 0 });

  const normBands = normalizeBands(raw, rate);

  const { O, onsets: rhythmOnsets } = detectRhythmOnsets(normBands, raw, rate, 1, groove);
  const kickFrames = rhythmOnsets.filter((o) => o.kick).map((o) => o.frame);
  const tempo = estimateTempo(O, rate, kickFrames);

  // Real pitch analysis on the actual samples: FFT peak tracking over the
  // full mix for melody/harmony, period search over the bass band (FFT
  // bins are far too coarse below ~100 Hz to separate semitones).
  onProgress?.({ phase: 'pitch', progress: 0 });
  const pitchFeatures = computePitchFeatures(mono, sampleRate);

  const melodyLane = extractPseudoLane(normBands, rate, {
    bandIndices: [2, 3, 4], pitchLo: 60, pitchHi: 96, role: Role.MELODY, onsetThreshold: 1,
  });
  const bassLane = extractPseudoLane(normBands, rate, {
    bandIndices: [0, 1], pitchLo: 28, pitchHi: 52, role: Role.BASS, onsetThreshold: 1,
  });
  const melodyMix = mixBandEnvelopes(normBands, [2, 3, 4]);
  const bassMix = mixBandEnvelopes(normBands, [0, 1]);

  const timeline = [];
  for (const o of rhythmOnsets) {
    timeline.push(makeNoteEvent({
      tMs: o.tMs, durMs: 90, pitch: o.pitch, vel: o.vel, role: Role.RHYTHM, kick: o.kick, src: 'audio', channel: 0,
    }));
  }
  for (const n of melodyLane) {
    const tracked = melodyPitchAt(pitchFeatures, n.tMs);
    const pitch = tracked ?? n.pitch;
    // Casting inside one mixed file: no track names exist, but the spectrum
    // does -- a note whose centroid rides far above its own fundamental is
    // a driven/synth lead (Midio's line), one that stays near it is a clean
    // instrument (Midasus's line). See melodyLaneForNote.
    timeline.push(makeNoteEvent({
      tMs: n.tMs, durMs: estimateSustainMs(melodyMix, rate, n.frame), pitch,
      vel: n.vel, role: Role.MELODY, src: 'audio', channel: 3,
      lane: melodyLaneForNote(pitch, brightnessAt(pitchFeatures, n.tMs)),
    }));
  }
  for (const n of bassLane) {
    const tracked = estimateBassPitchAt(bassMono, sampleRate, n.tMs);
    timeline.push(makeNoteEvent({
      tMs: n.tMs, durMs: estimateSustainMs(bassMix, rate, n.frame), pitch: tracked ?? n.pitch,
      vel: n.vel, role: Role.BASS, src: 'audio', channel: 1, lane: Lane.BROSHI,
    }));
  }

  // tempo.firstBarMs is already the first downbeat at/after t=0 (spec §1.2.5).
  // Walked with each window's own locally re-estimated period (tempo.curve)
  // rather than one period extrapolated across the whole song: a fixed
  // period accumulates drift error linearly with duration, and a live or
  // acoustic take not tracked to a click routinely drifts past what a rigid
  // grid can absorb. tempo.beatsPerBar carries a detected 3/4 (see
  // estimateTempo's meter search) instead of assuming 4/4 unconditionally.
  const barGrid = tempo.freeTime
    ? []
    : buildDriftAwareBarGrid(tempo.firstBarMs, durationMs, tempo.beatsPerBar, rate, tempo.curve, tempo.tau);

  // PAD chords: each bar's sustained harmonic content collapsed to its
  // strongest pitch classes and emitted as long chord tones -- the same
  // material a MIDI pad track would carry. Feeds VibeDirector's tonality
  // window, the composer strip, and the fingerprint's role mix. Free-time
  // audio chords on a fixed 2s pseudo-bar instead.
  const chordWindows = [];
  if (barGrid.length > 0) {
    for (let i = 0; i < barGrid.length; i++) {
      chordWindows.push([barGrid[i].ms, i + 1 < barGrid.length ? barGrid[i + 1].ms : durationMs]);
    }
  } else {
    for (let t = 0; t < durationMs; t += 2000) chordWindows.push([t, Math.min(durationMs, t + 2000)]);
  }
  const midMix = mixBandEnvelopes(normBands, [2, 3]);
  for (const [fromMs, toMs] of chordWindows) {
    const chord = windowChroma(pitchFeatures, fromMs, toMs, 3);
    if (chord.length < 2) continue; // a lone class is a melody note's residue, not harmony
    const frame = Math.min(midMix.length - 1, Math.round((fromMs / 1000) * rate));
    const vel = clamp01(0.25 + 0.5 * midMix[frame]);
    for (const c of chord) {
      timeline.push(makeNoteEvent({
        tMs: fromMs, durMs: Math.max(300, (toMs - fromMs) * 0.9), pitch: 60 + c.pc,
        vel: vel * (0.6 + 0.4 * c.strength), role: Role.PAD, src: 'audio', channel: 2,
      }));
    }
  }
  sortNoteEvents(timeline);

  // EnergyCurves must carry the song's TRUE relative loudness, not
  // normBands' per-band AGC (release tau=4s) -- an AGC'd quiet intro decays
  // its own follower down to the intro's peak and reads full-scale, while a
  // loud chorus normalizes against ITS OWN peak too, so nothing downstream
  // (CalmDirector, HypeDirector, the section/biome schedule, the mountain
  // groove, VibeDirector.epic, OrogenyDirector's climax finder...) can ever
  // tell the intro was quiet or the chorus was loud. normBands stays the
  // detection domain (onsets/pseudo-lanes/sustains want that local
  // contrast); this is the one place "how loud RIGHT NOW, relative to the
  // whole song" actually needs to be answered honestly.
  const refBands = globalBandReferences(raw);
  const energyCurves = new EnergyCurves(durationMs, rate);
  for (let i = 0; i < energyCurves.n; i++) {
    const frame = Math.min(raw[0].length - 1, i);
    energyCurves.setFrame(i, raw.map((b, bi) => clamp01((b[frame] ?? 0) / refBands[bi])));
  }

  // The song's analysis fingerprint: whole-song tonality + texture stats
  // the custom-biome importer turns into this file's unique world.
  const chroma = chromaHistogram(pitchFeatures);
  const tonality = tonalityFrom(chroma);
  const analysis = {
    chroma,
    tonic: tonality.tonic,
    mode: tonality.mode,
    majorness: tonality.majorness,
    tonalConfidence: tonality.confidence,
    brightness: meanBrightness(pitchFeatures),
    dynamicRange: dynamicRange(raw),
    stereoWidth: width,
  };

  // Song structure (StructureAnalyzer): a beat-synchronous chroma+timbre
  // self-similarity matrix, Foote novelty for the boundaries and a repetition
  // pass for the labels. Reuses the pitchFeatures FFT already computed above,
  // so it costs one matrix and no new analysis. BiomeManager prefers this
  // over its own band-energy novelty when the confidence clears its floor,
  // and falls back otherwise. MIDI and the demo timeline never reach here;
  // free-time audio does, via the even-step fallback grid below.
  const structurePoints = barGrid.length >= 8
    ? barGrid.map((b) => b.ms)
    : (() => { const p = []; for (let t = 0; t < durationMs; t += 2000) p.push(t); return p; })();
  // Section pacing is BiomeManager's call, not the analyzer's: pass its budget
  // through rather than letting analyzeStructure fall back to its own defaults,
  // so one set of constants governs both detectors and they can't drift apart.
  const structure = analyzeStructure({
    pointsMs: structurePoints, pitchFeatures, energyCurves, durationMs,
    minGapMs: MIN_SECTION_CUT_GAP_MS,
    maxCuts: sectionCutBudget(durationMs),
  });

  return {
    timeline, barGrid, durationMs,
    bpm: tempo.bpm, beatPeriodMs: tempo.beatPeriodMs, confidence: tempo.confidence, freeTime: tempo.freeTime,
    energyCurves, analysis, structure, stems: null,
  };
}
