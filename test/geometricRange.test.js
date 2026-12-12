import test from 'node:test';
import assert from 'node:assert/strict';
import { FLASH_CAP } from '../src/ui/Accessibility.js';
import { LerpCache } from '../src/utils/color.js';
import { mirageRecipe } from '../src/world/FataMorgana.js';
import { generateSilhouette } from '../src/world/SilhouetteGenerator.js';
import {
  drawFataMorgana, drawHorizonEQ, projectCelestial, ridgeEnvelope,
} from '../src/world/GeometricRange.js';

const stage = { width: 1280, height: 720 };

test('the moving silhouettes have seed-specific geometry and require no canvas allocation', () => {
  const build = seed => generateSilhouette({ seed, profile: 'alpine', geometryOnly: true });
  const strip = build(36);
  assert.deepEqual(build(36), strip);
  assert.notDeepEqual(build(37).ridge.heights, strip.ridge.heights);
  assert.equal(strip.ridge.heights.length, strip.width / strip.ridge.step + 1);
  assert.equal(strip.ridge.height, strip.height);
  assert.ok(strip.ridge.amplitude > 0);
});

test('rests move, a groove dances, and dense sound releases the mountains', () => {
  const read = level => ridgeEnvelope(5000, {
    sample: () => level, globalEnergyNorm: () => level,
  });
  assert.ok(read(0).groove > 0);
  assert.ok(read(0.4).groove > read(0).groove);
  assert.ok(read(0.4).groove > read(1).groove);
  assert.ok(read(1).sustain > read(0).sustain);
  assert.ok(read(1).kickMul < read(0.4).kickMul);
});

test('the range reads the 1.2s preceding an accent and respects reduced motion and structure confidence', () => {
  const times = [];
  const curves = {
    sample: (band, time) => { times.push(time); return 0.45; },
    globalEnergyNorm: () => 0.6,
  };
  const section = { startMs: 1000, endMs: 6000, meanEnergy: 0.7, relEnergy01: 1 };
  const prev = { meanEnergy: 0.35 };
  const read = (tMs, source, reduced) =>
    ridgeEnvelope(3000, curves, { tMs, vel: 1 }, section, prev, source, reduced);
  const onset = read(3000, 'ssm', false);
  assert.equal(times.length, 120);
  assert.ok(Math.min(...times) >= 1800 && Math.max(...times) < 3000);
  assert.equal(read(3001, 'ssm').gesture, 0);
  assert.ok(onset.gesture > read(2700, 'ssm').gesture);
  const reduced = read(3000, 'ssm', true);
  assert.ok(onset.gesture > reduced.gesture && onset.scaleMul > reduced.scaleMul);
  assert.ok(onset.scaleMul > read(3000, 'energy-novelty').scaleMul);
  assert.equal(read(3000, 'untrusted').scaleMul, 1);
});

test('the moon anchor follows camera translation, roll and zoom into cast coordinates', () => {
  const sky = { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 };
  const ground = { a: 0, b: 0.5, c: -0.5, d: 0, e: 100, f: -20 };
  const frame = { anchor: { x: 20, y: 10 }, alpha: 0.4, isMoon: true };
  assert.deepEqual(projectCelestial(frame, 8, sky, ground),
    { x: 120, y: 100, radius: 32, alpha: 0.4, isMoon: true });
  assert.equal(projectCelestial({ ...frame, alpha: 0 }, 8, sky, ground), null);
  assert.equal(projectCelestial(frame, 8, sky, { ...ground, b: 0 }), null);
});

globalThis.Path2D = class {
  constructor(path) { this.points = path?.points.slice() ?? []; }
  moveTo(x, y) { this.points.push([x, y]); }
  lineTo(x, y) { this.points.push([x, y]); }
  closePath() {}
};

function recordingContext() {
  return {
    globalAlpha: 1, fills: [], strokes: [], scales: [], line: [],
    beginPath() { this.line = []; }, closePath() {}, rect() {}, clip() {}, arc() {},
    moveTo() {}, lineTo(x, y) { this.line.push([x, y]); },
    createLinearGradient: () => ({ addColorStop() {} }),
    translate() {}, save() {}, restore() {}, fillRect() {},
    scale(x, y) { this.scales.push([x, y]); },
    stroke(path) { this.strokes.push({ path, alpha: this.globalAlpha }); },
    fill(path) { this.fills.push({ path, line: this.line, alpha: this.globalAlpha }); },
  };
}

test('the far optical mirage uses a compressed, dimmer echo of the same silhouette', () => {
  const ctx = recordingContext();
  drawFataMorgana(ctx, stage, 5500, mirageRecipe(23), 12, '#442288', false, true);
  const [upper, echo] = ctx.fills;
  assert.equal(upper.path, echo.path);
  assert.ok(echo.alpha < upper.alpha);
  assert.ok(upper.path.points.every(p => p.every(Number.isFinite)));
  assert.deepEqual(ctx.scales, [[1, 0.34]]);
});

test('EQ contour echoes persist on coarse settings and stay below the reduced flash cap', () => {
  function draw(top, detail, reduced) {
    const ctx = recordingContext();
    drawHorizonEQ(ctx, stage, 0, 0, [top, 0, 0, 0, 0, 0, 0], '#aabbff', 1, reduced, detail);
    return ctx;
  }
  const loud = draw(1, true, false);
  const quiet = draw(0, true, false);
  const reduced = draw(1, false, true);
  assert.ok(loud.strokes[0].path.points[1][1] < quiet.strokes[0].path.points[1][1]);
  assert.ok(loud.scales.length > reduced.scales.length && reduced.scales.length > 1);
  assert.equal(reduced.globalCompositeOperation, 'source-over');
  assert.ok([...reduced.fills, ...reduced.strokes].every(s => s.alpha <= FLASH_CAP));
});

test('a late-song ocean swell paints even without shoreline residents', async () => {
  const { BiomeManager } = await import('../src/world/BiomeManager.js');
  const bm = Object.assign(Object.create(BiomeManager.prototype), {
    _activeWithdrawal: () => 0,
    _activeTsunami: () => ({ centerX: 800, rowFrac: 0.3, scale: 0.8, heightScale: 1 }),
    _eqSmoothed: new Float32Array(7), _danceKickMs: 0, _danceKickAmp: 0,
    _oceanRows: [], _tsunamiFlecks: [], tSec: 259, budget: 1,
    _rotated: hex => hex, lerpCache: new LerpCache(),
  });
  const profile = { sky: ['#222255', '#7755aa', '#ff99dd'], celestial: { haloColor: '#ffffaa' } };
  const ctx = recordingContext();
  bm._drawOcean(ctx, stage, 5000, profile, profile, 1, true);
  const wall = ctx.fills.find(({ line }) => line.length >= 20);
  assert.ok(wall && wall.line.every(p => p.every(Number.isFinite)));
});
