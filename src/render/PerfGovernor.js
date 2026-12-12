// Perf-degradation ladder (spec §6.2): "under load it sheds in order: vision
// loop -> particle caps -> crack refraction -> L7 foreground veil -> biome
// crossfade quality." Sheds one rung after a sustained run of over-budget
// frames, recovers one rung after a sustained clean window — hysteresis so
// the ladder doesn't chatter around the budget line.
//
// This codebase never built the profile-blend memoization the spec's fifth
// rung ("crossfade quality 128->32 steps") would cheapen, and per-pixel
// crack refraction was likewise never implemented (§4.2.2 already marks it
// desktop-only/optional). Rather than gate fictional features, "crack
// refraction" here sheds the crack glow-tint stroke pass (the nearest real
// cost in that same draw call), and the crossfade-quality rung is folded
// into the particle rung it would otherwise duplicate.
//
// Mobile performance round: the ladder used to be reactive-only (shed after
// ~1s of visible jank, same speed regardless of how far over budget a frame
// ran) and shallow (its four rungs never touched the optional phenomena
// systems or the overlay-pass stack, the actual bulk of the frame on a
// weak GPU). Two extensions:
//  - `sample()` now weighs each over-budget frame by how far over it ran,
//    so a badly blown frame (2-3x budget) sheds a rung in a few frames
//    instead of ~60 — a barely-over-budget frame still takes ~1s, same as
//    before.
//  - Two deeper rungs (5-6) gate the optional phenomena layer and the
//    overlay-pass stack, so a device that's still over budget after the
//    original four rungs degrades to a clean core instead of stuttering.

// What sample() actually receives is the raw rAF-to-rAF delta: the frame
// PERIOD, vsync wait included -- not the time spent working inside it. So
// this threshold has to be a frame-period threshold, and the old value (15,
// described in its own comment as "16.6ms frame budget, ~15ms of it") was a
// WORK budget being compared against a period. On any 60Hz display that made
// every healthy frame ~16.67ms "over budget" and no frame ever clean: the
// accumulator reached 60 in about 54 frames, shed a rung, reset, and did it
// again -- MAX_LEVEL in roughly five seconds, on hardware that was keeping up
// perfectly, with recovery impossible because a clean frame could never
// occur. Everything gated on the deeper rungs (phenomena, the heavy overlay
// passes, the terrain's own detail) switched itself off a few seconds into
// every song on every machine.
//
// 18.5ms sits clear of a 60Hz period (16.67) plus its ordinary vsync jitter,
// and below the 20ms one bad frame is elsewhere taken to mean. Crossing it
// means the frame period slipped past ~54fps, which is a real dropped frame.
// A 120Hz display (8.3ms) is comfortably clean; a 30fps scene (33ms) still
// sheds, as it should.
export const FRAME_BUDGET_MS = 18.5;
const SHED_AFTER_FRAMES = 60; // ~1s sustained overage at 60fps, at exactly-at-budget severity
const SHED_WEIGHT_CAP = 6; // one catastrophic frame (tab hitch, GC pause) can't shed more than ~6 "normal" frames' worth
const RECOVER_AFTER_MS = 10000; // 10 clean seconds
// A clean frame used to zero the accumulator outright, so judder --
// frames alternating just above and below budget, the exact pattern that
// reads as visible stutter -- never built up the 60 units needed to shed
// a rung: every other frame wiped out the previous one's contribution.
// Decaying instead (by less than a single over-budget frame's minimum
// severity of 1) lets that alternating pattern still net-accumulate,
// while a genuinely sustained clean run still drains it to zero.
const OVER_DECAY_PER_CLEAN_FRAME = 0.5;
export const MAX_LEVEL = 6;

/** Resolve the initial shed level: a `?perf=lite|high` URL override wins;
 *  otherwise a coarse-pointer/small-viewport device heuristic starts a
 *  phone a rung down so the first second is already smooth rather than
 *  janky-then-corrected. */
export function resolvePerfStartLevel(search = '', { isCoarsePointer = false, isSmallViewport = false } = {}) {
  try {
    const raw = search || '';
    const q = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
    const p = (q.get('perf') || '').toLowerCase();
    if (p === 'lite') return 2;
    if (p === 'high') return 0;
  } catch { /* fall through to the device heuristic */ }
  return (isCoarsePointer || isSmallViewport) ? 1 : 0;
}

// Warm-up grace. Starting a song is inherently janky for a moment: two dozen
// 2048px silhouette strips get baked, shaders and fonts warm up, the first
// frames touch cold paths. None of that is steady-state overdraw, but the
// accumulator could not tell the difference -- at a catastrophic severity of
// 6 per frame it takes only ten such frames to shed a rung, so a load hitch
// alone could cascade several rungs before the scene had settled. That is
// exactly the "all the terrain detail is there for two seconds and then
// gone, permanently" report this exists to fix: everything gated on the
// deeper rungs (phenomena, the heavy overlay passes) was being switched off
// by the load, not by the frame cost of actually running.
//
// Frames inside the window still RENDER normally -- they simply do not vote
// on the shed level. Recovery is unaffected, so a machine that genuinely
// cannot afford the scene still sheds, just a moment later and on evidence
// from a settled frame rather than from its own loading screen.
export const WARMUP_MS = 2500;

// 8-bit mode's own floor, below what the ladder's own deepest rung reaches.
// The ladder is written for a machine that is trying to keep full quality
// and failing; 8-bit is a machine that was never going to manage it, whose
// player has said so. Both numbers below buy DRAW CALLS, not pixels -- at
// 320×180 rasterization is already nearly free, so per-call overhead is
// what is left to cut.
const RETRO_PARTICLE_MUL = 0.35; // vs 0.6 at the ladder's particle rung
// 128 still divides the 2048px strip evenly (16 slices/tile), which the
// dance-column blit requires -- see danceColumnWidth.
const RETRO_DANCE_COLUMN_WIDTH = 128;

export class PerfGovernor {
  constructor({ startLevel = 0, retro = false, retroPalette = false } = {}) {
    this._retro = !!retro;
    // "8-bit intensive": the palette pass rides on top of the retro floor,
    // never on its own -- quantizing a 4K frame would cost many times what
    // the whole rest of the frame does. Kept as its own flag rather than a
    // second level on the ladder because it is not a shed: it ADDS work, in
    // exchange for a look, which is the one thing the ladder never does.
    this._retroPalette = !!retroPalette && this._retro;
    this.level = this._retro ? MAX_LEVEL : Math.max(0, Math.min(MAX_LEVEL, startLevel));
    this._overCount = 0;
    this._cleanSinceMs = null;
    this._warmUntilMs = null;
    this._canvasW = 1280;
  }

  /** 8-bit mode (StagePresets.RETRO_PRESET): pin the ladder at its cheapest
   *  rung and hold it there. Pinning is the whole mechanism, not a detail --
   *  every quality gate in the codebase already asks this object what it may
   *  draw, so one flag here sheds all of it without a new gate anywhere else.
   *  It also has to be a PIN rather than a one-off jump to MAX_LEVEL: a
   *  320×180 frame with everything shed is cheap by construction, so the
   *  ladder's own recovery would read ten clean seconds, climb a rung, and
   *  within a minute of smooth play put every expensive pass back on --
   *  undoing the mode the player explicitly asked for, and doing it slowly
   *  enough to look like a mystery rather than a setting. */
  get retro() { return this._retro; }

  set retro(on) {
    const next = !!on;
    if (next === this._retro) return;
    this._retro = next;
    // Leaving either direction starts the ladder's evidence over: the frames
    // measured under the old mode say nothing about the new one.
    this._overCount = 0;
    this._cleanSinceMs = null;
    if (next) this.level = MAX_LEVEL;
    else this._retroPalette = false; // the palette pass never outlives the floor
  }

  /** Whether the composed frame should be quantized to the 256-color
   *  palette (PaletteQuantize.js). Only ever true alongside `retro`. */
  get retroPalette() { return this._retroPalette; }

  set retroPalette(on) { this._retroPalette = !!on && this._retro; }

  /** Restart the warm-up grace: call when a new song starts (or the world is
   *  rebuilt), since that is when the expensive one-off bake happens. */
  beginWarmup(nowMs) {
    this._warmUntilMs = nowMs + WARMUP_MS;
    this._overCount = 0;
    this._cleanSinceMs = null;
  }

  /** Call once per rendered frame with the raw rAF-to-rAF delta. */
  sample(deltaMs, nowMs) {
    // 8-bit mode holds the floor: neither shedding (already at the bottom)
    // nor recovering (see the `retro` setter -- recovery is exactly the
    // failure mode pinning exists to prevent).
    if (this._retro) { this.level = MAX_LEVEL; return; }
    // Opt-in, not automatic: a governor that has never been told a song is
    // starting behaves exactly as it always did. Seeding this implicitly on
    // the first sample would quietly change the meaning of every existing
    // caller and test for the sake of one call site that can just say so.
    if (this._warmUntilMs !== null && nowMs < this._warmUntilMs) return;
    if (deltaMs > FRAME_BUDGET_MS) {
      const severity = Math.min(SHED_WEIGHT_CAP, deltaMs / FRAME_BUDGET_MS);
      this._overCount += severity;
      this._cleanSinceMs = null;
      if (this._overCount >= SHED_AFTER_FRAMES && this.level < MAX_LEVEL) {
        this.level++;
        this._overCount = 0;
      }
    } else {
      this._overCount = Math.max(0, this._overCount - OVER_DECAY_PER_CLEAN_FRAME);
      if (this._cleanSinceMs === null) this._cleanSinceMs = nowMs;
      else if (this.level > 0 && nowMs - this._cleanSinceMs >= RECOVER_AFTER_MS) {
        this.level--;
        this._cleanSinceMs = nowMs;
      }
    }
  }

  // Ridge resolution. _drawDancingStrip blits the silhouette in vertical
  // slices, each at its own offset and scale, so the slice width IS the
  // sampling resolution of the dance: neighbouring slices differ by the
  // offset curve's slope times the width, and that difference is a hard
  // vertical step in the skyline. At 64px those steps terrace the mountains
  // visibly -- reported as the ridges looking low-resolution, which is
  // exactly what they were.
  //
  // Total pixels blitted is IDENTICAL at any width -- same strip, same area,
  // just sliced finer -- so the cost of narrowing is per-drawImage-call
  // overhead, not rasterization. That makes it a good ladder rung: spend the
  // calls on a machine that has them, keep the old width on one that does
  // not. Same rung as the rim light, which is the other thing that makes an
  // edge read as sharp.
  //
  // Must divide the 2048px strip width evenly. A width that does not (20 was
  // tried) leaves a ragged narrow column at the end of every tile, carrying
  // its own offset -- a discontinuity reintroduced once per tile, which is
  // the opposite of the point. Powers of two only.
  get danceColumnWidth() {
    if (this._retro) return RETRO_DANCE_COLUMN_WIDTH;
    const base = this.level < 1 ? 16 : this.level < 3 ? 32 : 64;
    return this._canvasW > 2560 ? Math.min(128, base * 2) : base;
  }

  /** Tell the governor the current backing-store width so resolution-aware
   *  quality gates (danceColumnWidth) can adapt. */
  set canvasWidth(w) { this._canvasW = w; }

  get visionAllowed() { return this.level < 1; }
  get particleMul() {
    if (this._retro) return RETRO_PARTICLE_MUL;
    return this.level >= 2 ? 0.6 : 1;
  }
  // Movement VII: the celestial-light passes join the same ladder -- rim
  // light is the pricier per-edge work so it sheds at the particle-cap
  // rung; contact shadows shed alongside crack glow, one rung later.
  get rimLightEnabled() { return this.level < 2; }
  get contactShadowsEnabled() { return this.level < 3; }
  get crackGlowEnabled() { return this.level < 3; }
  // Bloom (music-reactive post-pass, see Renderer._drawBloom): a few
  // downsampled offscreen draws plus one full-frame additive blit -- real
  // but modest cost, shed at the same rung as crack-glow.
  get bloomEnabled() { return this.level < 3; }
  get veilEnabled() { return this.level < 4; }
  // Deeper rungs: the optional phenomena layer (ReactionDiffusion ground
  // texture, CymaticField, Murmuration, SkyEnsemble planets, FarVignettes,
  // MeteorShower) -- all genuinely optional atmosphere, none of it gameplay.
  get phenomenaFull() { return this.level < 5; }
  // RainbowBrush: up to 320 additive dabs redrawn every frame, purely
  // cosmetic trail decoration -- widened spacing via particleMul but never
  // actually gated by a rung. Sheds alongside the other optional atmosphere.
  get brushEnabled() { return this.level < 5; }
  // Collapse the three depth-haze layers to one once still over budget past
  // the phenomena cut.
  get hazeLayers() { return this.level < 6 ? 3 : 1; }
  // The heaviest overlay passes: film-grade wash + vignette, and the hype
  // frame's echo self-blit.
  get heavyPostFx() { return this.level < 6; }

  /** Resolution scale factor (0 < s <= 1) that fitCanvas should apply to the
   *  chosen stage preset. At high perf pressure the backing store shrinks,
   *  CSS-upscaled to fill the viewport — the single biggest win because every
   *  fill/composite/blit scales quadratically with pixel count.
   *  Use a height ceiling on each rung. Small presets keep their native
   *  pixel grid, while 720p and 1080p can now shed raster work too. */
  resolutionScale(presetH) {
    if (this._retro || !Number.isFinite(presetH) || presetH <= 0) return 1;
    const ceiling = [Infinity, Infinity, 1080, 900, 720, 630, 540][this.level];
    return Math.min(1, ceiling / presetH);
  }
}
