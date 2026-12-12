import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerfGovernor, MAX_LEVEL, resolvePerfStartLevel, FRAME_BUDGET_MS } from '../src/render/PerfGovernor.js';

// Derived from the budget rather than hardcoded, so these test the
// severity-weighted shedding BEHAVIOUR and not a particular threshold --
// the old literals silently encoded a 15ms budget that turned out to be
// measuring the wrong quantity entirely (see FRAME_BUDGET_MS).
const BARELY_OVER = FRAME_BUDGET_MS + 0.1;   // severity ~1.0
const TRIPLE = FRAME_BUDGET_MS * 3;          // severity 3.0
const framesToShed = (deltaMs) => Math.ceil(60 / Math.min(6, deltaMs / FRAME_BUDGET_MS));

function feedFrames(gov, n, deltaMs, startMs = 0, stepMs = 16.6) {
  let t = startMs;
  for (let i = 0; i < n; i++) { gov.sample(deltaMs, t); t += stepMs; }
  return t;
}

test('stays at level 0 under a healthy frame budget', () => {
  const gov = new PerfGovernor();
  feedFrames(gov, 200, 10);
  assert.equal(gov.level, 0);
  assert.equal(gov.visionAllowed, true);
  assert.equal(gov.particleMul, 1);
  assert.equal(gov.crackGlowEnabled, true);
  assert.equal(gov.bloomEnabled, true);
  assert.equal(gov.veilEnabled, true);
  assert.equal(gov.rimLightEnabled, true);
  assert.equal(gov.contactShadowsEnabled, true);
});

test('sheds one rung after sustained over-budget frames, in spec order', () => {
  const gov = new PerfGovernor();
  // A modest overage: severity-weighted shedding crosses the threshold
  // sooner than the 60-frame nominal (see the scaled-shedding tests below).
  const over = FRAME_BUDGET_MS * (20 / 15); // same proportional overage as before
  const n = framesToShed(over);
  feedFrames(gov, n - 1, over);
  assert.equal(gov.level, 0, 'should not shed before the sustained-severity threshold');
  feedFrames(gov, 1, over);
  assert.equal(gov.level, 1);
  assert.equal(gov.visionAllowed, false, 'vision loop sheds first');
  assert.equal(gov.particleMul, 1, 'particles untouched at level 1');
  assert.equal(gov.rimLightEnabled, true, 'rim light untouched at level 1');
  assert.equal(gov.contactShadowsEnabled, true, 'contact shadows untouched at level 1');
});

test('rim light sheds at level 2 alongside the particle cap; contact shadows survive one rung longer', () => {
  const gov = new PerfGovernor();
  const over2 = FRAME_BUDGET_MS * (20 / 15);
  feedFrames(gov, framesToShed(over2) * 2, over2); // two shed rungs -> level 2
  assert.equal(gov.level, 2);
  assert.equal(gov.particleMul, 0.6);
  assert.equal(gov.rimLightEnabled, false);
  assert.equal(gov.contactShadowsEnabled, true, 'contact shadows shed at level 3, not 2');
});

test('a frame barely over budget still takes ~60 frames (~1s) to shed', () => {
  const gov = new PerfGovernor();
  feedFrames(gov, 59, BARELY_OVER);
  assert.equal(gov.level, 0);
  feedFrames(gov, 1, BARELY_OVER);
  assert.equal(gov.level, 1);
});

test('a badly over-budget frame sheds a rung in far fewer frames', () => {
  const gov = new PerfGovernor();
  // 3x budget -- severity 3, so 20 frames (not 60) sheds.
  feedFrames(gov, 19, TRIPLE);
  assert.equal(gov.level, 0);
  feedFrames(gov, 1, TRIPLE);
  assert.equal(gov.level, 1);
});

test('severity is capped so one catastrophic frame cannot shed multiple rungs at once', () => {
  const gov = new PerfGovernor();
  gov.sample(5000, 0); // one huge stall (e.g. a tab coming back into focus)
  assert.equal(gov.level, 0, 'a single frame, however bad, only ever adds capped severity');
});

test('sheds progressively further under sustained pressure', () => {
  const gov = new PerfGovernor();
  let t = 0;
  // Barely-over-budget severity (~1x) so each 60-frame batch sheds exactly
  // one rung with no carry-over into the next, isolating "does the ladder
  // walk down in order" from the severity-scaling behavior (tested above).
  for (let lvl = 1; lvl <= MAX_LEVEL; lvl++) {
    t = feedFrames(gov, 60, BARELY_OVER, t);
    assert.equal(gov.level, lvl);
  }
  // Fully shed: every lever off.
  assert.equal(gov.visionAllowed, false);
  assert.equal(gov.particleMul, 0.6);
  assert.equal(gov.crackGlowEnabled, false);
  assert.equal(gov.bloomEnabled, false);
  assert.equal(gov.veilEnabled, false);
  assert.equal(gov.phenomenaFull, false);
  assert.equal(gov.hazeLayers, 1);
  assert.equal(gov.heavyPostFx, false);
  assert.equal(gov.brushEnabled, false);

  // Further over-budget frames don't shed past MAX_LEVEL.
  feedFrames(gov, 200, 20, t);
  assert.equal(gov.level, MAX_LEVEL);
});

test('a single over-budget frame does not reset recovery progress unnecessarily, but recovers after 10 clean seconds', () => {
  const gov = new PerfGovernor();
  let t = feedFrames(gov, 60, 20, 0); // shed to level 1
  assert.equal(gov.level, 1);

  // Under 10s of clean frames: no recovery yet.
  t = feedFrames(gov, 100, 5, t, 90); // ~9s of clean frames
  assert.equal(gov.level, 1);

  // Push past the 10s clean threshold.
  t = feedFrames(gov, 20, 5, t, 90); // another ~1.8s
  assert.equal(gov.level, 0);
});

test('judder -- frames alternating just above and below budget -- still sheds a rung eventually', () => {
  const gov = new PerfGovernor();
  let t = 0;
  // Alternate one badly-over-budget frame (severity 2) with one clean frame.
  // A hard reset-to-zero on every clean frame would erase all accumulated
  // severity and this loop would never shed; decaying instead lets it
  // net-accumulate every pair.
  for (let i = 0; i < 400 && gov.level === 0; i++) {
    gov.sample(30, t); t += 16.6;
    gov.sample(5, t); t += 16.6;
  }
  assert.equal(gov.level, 1, 'sustained judder should shed a rung, not stay at 0 forever');
});

test('deeper rungs (5-6) gate phenomena and the overlay-pass stack, past the original four', () => {
  const gov = new PerfGovernor();
  gov.level = 4;
  assert.equal(gov.phenomenaFull, true, 'still full at the end of the original ladder');
  assert.equal(gov.hazeLayers, 3);
  assert.equal(gov.heavyPostFx, true);
  assert.equal(gov.brushEnabled, true, 'brush still on at the end of the original ladder');

  gov.level = 5;
  assert.equal(gov.phenomenaFull, false, 'rung 5 sheds optional phenomena');
  assert.equal(gov.hazeLayers, 3, 'haze still full at rung 5');
  assert.equal(gov.heavyPostFx, true);
  assert.equal(gov.brushEnabled, false, 'rung 5 sheds the rainbow brush alongside phenomena');

  gov.level = 6;
  assert.equal(gov.phenomenaFull, false);
  assert.equal(gov.hazeLayers, 1, 'rung 6 collapses haze to a single layer');
  assert.equal(gov.heavyPostFx, false, 'rung 6 also drops the heaviest overlay passes');
  assert.equal(gov.brushEnabled, false);
});

test('constructor accepts a proactive startLevel, clamped to [0, MAX_LEVEL]', () => {
  assert.equal(new PerfGovernor().level, 0, 'defaults to 0');
  assert.equal(new PerfGovernor({ startLevel: 2 }).level, 2);
  assert.equal(new PerfGovernor({ startLevel: -3 }).level, 0, 'clamped at the floor');
  assert.equal(new PerfGovernor({ startLevel: 99 }).level, MAX_LEVEL, 'clamped at the ceiling');
});

test('resolvePerfStartLevel: ?perf=lite|high overrides the device heuristic', () => {
  assert.equal(resolvePerfStartLevel('?perf=lite', { isCoarsePointer: false }), 2);
  assert.equal(resolvePerfStartLevel('?perf=high', { isCoarsePointer: true }), 0);
  assert.equal(resolvePerfStartLevel('perf=lite'), 2, 'works without a leading ?');
});

test('resolvePerfStartLevel: falls back to a coarse-pointer/small-viewport device heuristic', () => {
  assert.equal(resolvePerfStartLevel('', {}), 0, 'a normal desktop starts at full quality');
  assert.equal(resolvePerfStartLevel('', { isCoarsePointer: true }), 1, 'touch devices start a rung down');
  assert.equal(resolvePerfStartLevel('', { isSmallViewport: true }), 1, 'small viewports start a rung down');
});

test('resolvePerfStartLevel tolerates a malformed search string', () => {
  assert.equal(resolvePerfStartLevel(undefined, {}), 0);
});

test('an over-budget frame during a clean streak resets the recovery timer', () => {
  const gov = new PerfGovernor();
  let t = feedFrames(gov, 60, 20, 0); // shed to level 1
  t = feedFrames(gov, 100, 5, t, 90); // ~9s clean, not yet recovered
  assert.equal(gov.level, 1);

  gov.sample(20, t); // one bad frame resets the clean-streak clock
  t += 90;
  t = feedFrames(gov, 100, 5, t, 90); // another ~9s clean — still shy of 10s since reset
  assert.equal(gov.level, 1, 'recovery timer should have restarted after the interruption');
});

// --- Warm-up grace -------------------------------------------------------
// Starting a song bakes two dozen 2048px strips and touches every cold path
// in the renderer. Those frames are catastrophically long but say nothing
// about steady-state cost, and at severity 6 apiece only ten of them shed a
// rung -- so a load hitch alone used to cascade the governor several rungs
// deep and switch off every optional pass permanently, which is what "the
// terrain detail is only there for the first two seconds" actually was.

test('a load hitch does not vote: the warm-up window absorbs it', async () => {
  const { PerfGovernor, WARMUP_MS } = await import('../src/render/PerfGovernor.js');
  const g = new PerfGovernor({ startLevel: 0 });
  let t = 0;
  g.beginWarmup(t);   // what main.js does the moment a song starts
  // 120 catastrophic frames, all inside the warm-up window.
  for (let i = 0; i < 120; i++) { g.sample(200, t); t += 12; }
  assert.equal(g.level, 0, 'the bake must not shed a single rung');
  assert.ok(t < WARMUP_MS, 'sanity: this burst really was inside the window');
});

test('a genuinely over-budget scene still sheds, just after the window', async () => {
  const { PerfGovernor, WARMUP_MS } = await import('../src/render/PerfGovernor.js');
  const g = new PerfGovernor({ startLevel: 0 });
  g.beginWarmup(0);
  let t = WARMUP_MS + 1;
  for (let i = 0; i < 400; i++) { g.sample(45, t); t += 16; }
  assert.ok(g.level > 0, 'a sustained real overage must still shed');
});

test('beginWarmup re-arms the grace for a new song', async () => {
  const { PerfGovernor, WARMUP_MS } = await import('../src/render/PerfGovernor.js');
  const g = new PerfGovernor({ startLevel: 0 });
  let t = 0;
  g.beginWarmup(t);
  t += WARMUP_MS + 1;
  g.beginWarmup(t);                       // new song loads here
  for (let i = 0; i < 120; i++) { g.sample(200, t); t += 12; }
  assert.equal(g.level, 0, 'the second song\'s bake must be absorbed too');
});

test('a machine holding a steady 60fps must never shed a rung', () => {
  // sample() is fed the raw rAF-to-rAF delta, which is the frame PERIOD
  // (~16.67ms on a 60Hz display), not the time spent working inside it.
  // Compared against a 15ms *work* budget, every healthy frame counted as
  // over budget and no frame was ever clean, so the accumulator marched to
  // 60 in under a second, shed a rung, and repeated -- reaching MAX_LEVEL in
  // ~5s and never recovering, on hardware that was keeping up perfectly.
  // That is what "the textures disappear after 2 seconds" actually was.
  const gov = new PerfGovernor({ startLevel: 0 });
  let t = 0;
  for (let i = 0; i < 60 * 20; i++) { gov.sample(1000 / 60, t); t += 1000 / 60; }
  assert.equal(gov.level, 0, `shed to ${gov.level} while holding 60fps`);
});

test('ordinary vsync jitter at 60fps is not an overage either', () => {
  const gov = new PerfGovernor({ startLevel: 0 });
  let t = 0;
  for (let i = 0; i < 60 * 20; i++) {
    const d = i % 7 === 0 ? 17.6 : 16.7; // the usual ragged edge of a 60Hz vsync
    gov.sample(d, t); t += d;
  }
  assert.equal(gov.level, 0, `jitter alone shed to ${gov.level}`);
});

test('a machine genuinely missing frames still sheds', () => {
  const gov = new PerfGovernor({ startLevel: 0 });
  let t = 0;
  for (let i = 0; i < 60 * 20; i++) { gov.sample(33.3, t); t += 33.3; } // a hard 30fps
  assert.ok(gov.level > 0, 'a real 30fps scene must still degrade');
});

// ── 8-bit mode (StagePresets.RETRO_PRESET) ─────────────────────────
//
// The menu entry only means something if the governor actually holds the
// floor. Two things have to be true and neither is automatic: every gate
// reports its cheapest answer, and the ladder never climbs back out.

test('8-bit mode starts pinned at the cheapest rung with every optional pass off', () => {
  const gov = new PerfGovernor({ retro: true });
  assert.equal(gov.retro, true);
  assert.equal(gov.level, MAX_LEVEL);
  assert.equal(gov.visionAllowed, false);
  assert.equal(gov.rimLightEnabled, false);
  assert.equal(gov.contactShadowsEnabled, false);
  assert.equal(gov.crackGlowEnabled, false);
  assert.equal(gov.bloomEnabled, false);
  assert.equal(gov.veilEnabled, false);
  assert.equal(gov.phenomenaFull, false);
  assert.equal(gov.brushEnabled, false);
  assert.equal(gov.heavyPostFx, false);
  assert.equal(gov.hazeLayers, 1);
});

test('8-bit mode does not recover out of itself after clean frames', () => {
  // THE regression this pins. A 320x180 frame with everything shed is cheap
  // by construction, so every frame reads clean -- the ordinary recovery
  // path would climb a rung every 10s and hand back full quality within a
  // minute, silently undoing the setting the player picked.
  const gov = new PerfGovernor({ retro: true });
  let t = 0;
  for (let i = 0; i < 60 * 120; i++) { gov.sample(1000 / 60, t); t += 1000 / 60; } // 2 clean minutes
  assert.equal(gov.level, MAX_LEVEL, `recovered to ${gov.level} -- 8-bit mode leaked away`);
  assert.equal(gov.heavyPostFx, false);
});

test('8-bit mode holds the floor at a 30fps cap as well as at 60', () => {
  // At a 30fps cap the draw is skipped every other frame but rAF still
  // fires at the display's own rate, so the governor sees ~16.7ms deltas at
  // 60Hz and ~33.3ms ones if the display itself is 30Hz. Neither may move it.
  for (const deltaMs of [1000 / 60, 1000 / 30]) {
    const gov = new PerfGovernor({ retro: true });
    let t = 0;
    for (let i = 0; i < 60 * 60; i++) { gov.sample(deltaMs, t); t += deltaMs; }
    assert.equal(gov.level, MAX_LEVEL, `moved off the floor at ${(1000 / deltaMs).toFixed(0)}fps`);
  }
});

test('8-bit mode buys draw calls too, below what the ladder alone reaches', () => {
  const laddered = new PerfGovernor({ startLevel: MAX_LEVEL });
  const retro = new PerfGovernor({ retro: true });
  assert.ok(
    retro.particleMul < laddered.particleMul,
    `retro particleMul ${retro.particleMul} should undercut the ladder's ${laddered.particleMul}`,
  );
  assert.ok(retro.particleMul > 0, 'particles thinned, not switched off entirely');
  assert.ok(
    retro.danceColumnWidth >= laddered.danceColumnWidth,
    'wider dance columns mean fewer per-ridge blit calls',
  );
  // _drawDancingStrip slices a 2048px strip into columns of this width; a
  // width that does not divide it evenly leaves a ragged column per tile.
  assert.equal(2048 % retro.danceColumnWidth, 0);
});

test('leaving 8-bit mode hands the ladder back, rather than staying pinned', () => {
  const gov = new PerfGovernor({ retro: true });
  let t = 0;
  for (let i = 0; i < 100; i++) { gov.sample(1000 / 60, t); t += 1000 / 60; }
  assert.equal(gov.level, MAX_LEVEL);

  gov.retro = false;
  assert.equal(gov.retro, false);
  assert.equal(gov.particleMul, 0.6, 'back on the ladder\'s own particle rung');
  // And it can now climb back out on clean frames like any other run.
  for (let i = 0; i < 60 * 30; i++) { gov.sample(1000 / 60, t); t += 1000 / 60; }
  assert.ok(gov.level < MAX_LEVEL, `stayed pinned at ${gov.level} after leaving retro`);
});

test('entering 8-bit mode mid-song drops straight to the floor from any level', () => {
  const gov = new PerfGovernor({ startLevel: 0 });
  assert.equal(gov.heavyPostFx, true);
  gov.retro = true;
  assert.equal(gov.level, MAX_LEVEL);
  assert.equal(gov.heavyPostFx, false);
  assert.equal(gov.phenomenaFull, false);
});

test('a warm-up grace does not let 8-bit mode drift off the floor', () => {
  // beginWarmup() makes sample() return early; the retro pin must not
  // depend on sample() running at all.
  const gov = new PerfGovernor({ retro: true });
  gov.beginWarmup(0);
  for (let i = 0; i < 200; i++) gov.sample(500, i * 12); // catastrophic frames, inside warm-up
  assert.equal(gov.level, MAX_LEVEL);
  assert.equal(gov.retro, true);
});

// ── 8-bit intensive (StagePresets.PALETTE_PRESET) ──────────────────
//
// The palette pass is the one thing in this file that ADDS work rather than
// shedding it, so it is deliberately not a rung: it is a flag that only
// holds while the retro floor does.

test('the palette pass rides on the retro floor and never runs without it', () => {
  const intensive = new PerfGovernor({ retro: true, retroPalette: true });
  assert.equal(intensive.retro, true);
  assert.equal(intensive.retroPalette, true);
  assert.equal(intensive.level, MAX_LEVEL, 'intensive still sheds everything the cheap mode does');

  // Asking for the palette without the floor would quantize a full-size
  // frame -- many times the cost of everything else in it.
  const paletteOnly = new PerfGovernor({ retro: false, retroPalette: true });
  assert.equal(paletteOnly.retroPalette, false);
  assert.equal(paletteOnly.level, 0, 'and it must not silently pin the ladder either');
});

test('plain 8-bit does not quietly get the palette pass', () => {
  const plain = new PerfGovernor({ retro: true });
  assert.equal(plain.retro, true);
  assert.equal(plain.retroPalette, false);
});

test('leaving retro drops the palette pass with it', () => {
  const gov = new PerfGovernor({ retro: true, retroPalette: true });
  gov.retro = false;
  assert.equal(gov.retroPalette, false, 'a full-resolution frame must never stay quantized');
  // And it cannot be switched back on while the floor is off.
  gov.retroPalette = true;
  assert.equal(gov.retroPalette, false);
});

test('switching between the two 8-bit modes mid-song toggles only the palette', () => {
  const gov = new PerfGovernor({ retro: true });
  gov.retroPalette = true;
  assert.equal(gov.retroPalette, true);
  assert.equal(gov.level, MAX_LEVEL);
  gov.retroPalette = false;
  assert.equal(gov.retroPalette, false);
  assert.equal(gov.retro, true, 'the cheap floor stays put either way');
  assert.equal(gov.level, MAX_LEVEL);
});

test('the palette pass does not disturb the pin: intensive still never recovers', () => {
  const gov = new PerfGovernor({ retro: true, retroPalette: true });
  let t = 0;
  for (let i = 0; i < 60 * 120; i++) { gov.sample(1000 / 60, t); t += 1000 / 60; }
  assert.equal(gov.level, MAX_LEVEL);
  assert.equal(gov.retroPalette, true);
});

test('adaptive backing sizes spare small presets and preserve the 8-bit grid', () => {
  for (const [level, height] of [1080, 1080, 1080, 900, 720, 630, 540].entries()) {
    const governor = new PerfGovernor({ startLevel: level });
    assert.equal(Math.round(governor.resolutionScale(1080) * 1080), height);
    assert.equal(governor.resolutionScale(480), 1);
  }
  assert.equal(new PerfGovernor({ retro: true }).resolutionScale(180), 1);
});
