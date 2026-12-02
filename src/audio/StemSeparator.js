// Seven-band separation with Linkwitz-Riley 24 dB/octave crossovers.
import { BANDS } from './bands.js';

const CROSSOVERS = BANDS.slice(1).map(([lo]) => lo);
const BUTTERWORTH_Q = Math.SQRT1_2;
const BUTTERWORTH_Q_DB = 20 * Math.log10(BUTTERWORTH_Q);

function usableCrossovers(sampleRate) {
  return CROSSOVERS.filter((hz) => hz < sampleRate / 2);
}

function appendFilter(ctx, input, type, hz) {
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  // Web Audio takes low/high-pass Q in decibels and all-pass Q as a ratio.
  filter.Q.value = type === 'allpass' ? BUTTERWORTH_Q : BUTTERWORTH_Q_DB;
  input.connect(filter);
  return filter;
}

function appendCrossover(ctx, input, type, hz) {
  return appendFilter(ctx, appendFilter(ctx, input, type, hz), type, hz);
}

async function renderBand(srcBuf, bandIndex, crossovers, phaseCoherent = true) {
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const { numberOfChannels, length, sampleRate } = srcBuf;
  const ctx = new OfflineCtx(numberOfChannels, length, sampleRate);
  if (bandIndex > crossovers.length) return ctx.createBuffer(numberOfChannels, length, sampleRate);

  const src = ctx.createBufferSource();
  src.buffer = srcBuf;
  let node = src;
  const firstHighpass = phaseCoherent ? 0 : Math.max(0, bandIndex - 1);
  for (let i = firstHighpass; i < bandIndex; i++) {
    node = appendCrossover(ctx, node, 'highpass', crossovers[i]);
  }
  if (bandIndex < crossovers.length) {
    node = appendCrossover(ctx, node, 'lowpass', crossovers[bandIndex]);
  }
  // Each LR4 split sums to a second-order all-pass. Match the phase of
  // later splits on this output so all seven bands add to unity gain.
  if (phaseCoherent) {
    for (let i = bandIndex + 1; i < crossovers.length; i++) {
      node = appendFilter(ctx, node, 'allpass', crossovers[i]);
    }
  }
  node.connect(ctx.destination);
  src.start(0);
  return ctx.startRendering();
}

/** @returns {Promise<AudioBuffer[]>} 7 band-limited AudioBuffers, same length/rate as the source. */
export async function separateStems(sourceBuffer, onProgress = null) {
  const crossovers = usableCrossovers(sourceBuffer.sampleRate);
  let done = 0;
  const renders = BANDS.map((_, i) =>
    renderBand(sourceBuffer, i, crossovers).then((buf) => {
      done++;
      if (onProgress) onProgress(done / BANDS.length);
      return buf;
    }));
  return Promise.all(renders);
}

/**
 * Renders the 7 bands ONE AT A TIME rather than all in parallel, handing
 * each to `onBand(index, buffer)` as soon as it's ready. separateStems'
 * Promise.all keeps every band's full-length AudioBuffer resident
 * simultaneously purely so the caller can iterate them together afterward
 * -- 7 stereo buffers the length of the source track, ~565MB for a 4-minute
 * 44.1kHz song, and a real OOM risk on mobile. A caller that only needs each
 * band's compact envelope (a few hundred bytes/second, not the raw audio)
 * can extract it inside `onBand` and let the buffer fall out of scope before
 * the next render starts, so peak memory is bounded by ONE band's buffer
 * rather than all seven.
 *
 * Sequential rather than parallel: OfflineAudioContext rendering is native
 * and reasonably fast on its own, so the loss from giving up 7-way
 * concurrency is a rendering-time cost; the 565MB simultaneous peak is a
 * memory-budget cost that can crash the tab outright. The former is the
 * safer trade.
 *
 * Aborting stops delivery and further rendering once the current native
 * render or async band callback settles.
 * `phaseCoherent: false` applies just the band's two edges for envelope and
 * pitch analysis, which can use the individual band without recombining it.
 */
export async function separateStemsSequential(sourceBuffer, onBand, onProgress = null,
  { signal, phaseCoherent = true } = {}) {
  const crossovers = usableCrossovers(sourceBuffer.sampleRate);
  for (let i = 0; i < BANDS.length; i++) {
    signal?.throwIfAborted();
    const buf = await renderBand(sourceBuffer, i, crossovers, phaseCoherent);
    signal?.throwIfAborted();
    await onBand(i, buf);
    signal?.throwIfAborted();
    if (onProgress) onProgress((i + 1) / BANDS.length);
  }
}
