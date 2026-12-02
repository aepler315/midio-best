import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/render/Renderer.js';
import { BiomeManager } from '../src/world/BiomeManager.js';

test('catalogue stars and planets keep their coordinates as the song plays', () => {
  const biomes = Object.assign(Object.create(BiomeManager.prototype), {
    openingGain: 1,
    stars: [{ xFrac: 0.3, yFrac: 0.2, bright: 0.8, phase: 1, layer: 1, size: 1 }],
    planets: [{ xFrac: 0.7, yFrac: 0.6, bright: 0.8, altitude01: 0.4, hue: 45, sat: 70, size: 1 }],
    dustLanes: [],
    deepSky: [],
  });
  const points = [];
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, fill() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect(x, y, width, height) { if (width === 1 && height === 1) points.push([x, y]); },
    arc(x, y) { points.push([x, y]); },
  };
  const stage = { width: 1280, height: 720 };
  const biome = { fx: 'starTwinkle' };
  const draw = (timeSec) => {
    biomes.tSec = timeSec;
    biomes._drawStarfield(ctx, stage, biome, biome, 0, 1);
    return points.splice(0);
  };
  const opening = draw(0);
  assert.equal(opening.length, 3);
  assert.deepEqual(draw(90), opening);
});

function stageAngles(timeMs, { reducedFlash = false, kind = 'alpine', zoom = 1 } = {}) {
  let angle = 0;
  const saved = [];
  const ctx = {
    setTransform() { angle = 0; },
    clearRect() {}, translate() {},
    rotate(rad) { angle += rad; },
    save() { saved.push(angle); },
    restore() { angle = saved.pop(); },
  };
  const angles = {};
  const renderer = new Renderer({ width: 1280, height: 720, getContext: () => ctx });
  renderer._drawMidio = () => { angles.cast = angle; };
  renderer._drawDropShockwave = () => {};
  renderer._drawDropMotionBlur = () => {};
  renderer._drawBloom = () => {};
  renderer._drawHeatDistortion = () => {};
  renderer.composer = { draw() { angles.hud = angle; } };
  const sim = {
    timeMs, reducedFlash,
    camera: { zoom, roll: 0, shakeX: 0, shakeY: 0 },
    conductor: {},
    perf: { contactShadowsEnabled: false },
    midio: { halfWidth: 23, groundY: 625 },
    lerpState: () => ({ worldX: 0, midioX: 300, midioY: 625, scaleX: 1 }),
    biomes: {
      world: { kind },
      currentLight: () => null,
      draw(ctx, _stage, _x, _origin, _voyage, _particles, _perf, groundView, skyView) {
        angles.horizon = angle;
        ctx.save();
        skyView.apply();
        angles.sky = angle;
        ctx.restore();
        groundView.apply();
        angles.ground = angle;
      },
      drawForeground() {},
    },
  };
  renderer.draw(sim, 0);
  return angles;
}

test('the Teton horizon, ground and cast bank together under a level sky and HUD', () => {
  const early = stageAngles(5000);
  const late = stageAngles(15000, { zoom: 0.66 });
  assert.ok(early.horizon > 0.016 && late.horizon < -0.016);
  for (const sample of [early, late]) {
    assert.ok(Math.abs(sample.horizon) < 0.05, 'bank remains subtle');
    assert.equal(sample.ground, sample.horizon);
    assert.equal(sample.cast, sample.ground);
    assert.equal(sample.sky, 0);
    assert.equal(sample.hud, 0);
  }
});

test('reduced motion and enclosed worlds have no added bank', () => {
  assert.equal(stageAngles(5000, { reducedFlash: true }).horizon, 0);
  assert.equal(stageAngles(5000, { kind: 'abyssal' }).horizon, 0);
  assert.equal(stageAngles(5000, { kind: 'nave' }).horizon, 0);
});
