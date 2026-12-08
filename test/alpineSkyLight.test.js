import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawAlpineSkyLight } from '../src/render/AlpineSkyLight.js';

function sky(overrides = {}) {
  const draws = [];
  const gradient = () => ({ stops: [], addColorStop(at, color) { this.stops.push([at, color]); } });
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    translate() {}, scale() {},
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    fillRect() { draws.push(this.fillStyle.stops); },
    fill() { draws.push(this.fillStyle.stops); },
    stroke() { draws.push(this.strokeStyle.stops); },
  };
  drawAlpineSkyLight(ctx, { width: 1280, height: 720 }, {
    celestial: { isMoon: true, alt: 0.8, alpha: 1, anchor: { x: 800, y: 140 } },
    color: '#a8d6ed', night: 1, opening: 1, groove: 0.6, upperEnergy: 0.7,
    cloud: 0, storm: 0, auroraBias: 0, phase: 0.45, time: 12, reducedFlash: false,
    detail: true, ...overrides,
  });
  return draws;
}

const peakAlpha = (stops) => Math.max(...stops.map(([, color]) => Number(color.split(',').at(-1).slice(0, -1))));

test('the aurora opens with sustained energy and goes away in daylight', () => {
  const bright = sky();
  const quiet = sky({ groove: 0, upperEnergy: 0 });
  assert.ok(peakAlpha(bright[3]) > peakAlpha(quiet[3]) * 3);
  assert.equal(sky({ night: 0.72 }).length, 1);
  assert.equal(sky({ opening: 0 }).length, 0);
});

test('storm cover and reduced flash damp the curtain, and low detail keeps a single band', () => {
  const clear = sky();
  assert.ok(peakAlpha(sky({ cloud: 1, storm: 1 })[3]) < peakAlpha(clear[3]) * 0.2);
  assert.ok(peakAlpha(sky({ reducedFlash: true })[3]) < peakAlpha(clear[3]) * 0.4);
  assert.equal(sky({ detail: false }).length, 3);
});
