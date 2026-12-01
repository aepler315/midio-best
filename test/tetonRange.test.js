import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  drawLodgepoleSpur, drawTetonMassif, preloadTetonRange, tetonLayout, tetonMassifForSong,
} from '../src/render/TetonRange.js';

const stage = { width: 1280, height: 720 };

test('a long camera pan keeps the whole stage covered and preserves photographic proportions', () => {
  const first = tetonLayout(stage, 625, 0);
  const later = tetonLayout(stage, 625, 1000);
  assert.ok(later.mountainX < first.mountainX);
  assert.ok(later.treeScroll - first.treeScroll > first.mountainX - later.mountainX);
  for (const distance of [-1e8, 0, 4800, 1e8]) {
    const p = tetonLayout(stage, 625, distance);
    assert.ok(p.mountainX <= 0 && p.mountainX + p.mountainW >= stage.width);
    assert.equal(p.mountainW / p.mountainH, 3);
    assert.equal(p.treeW / p.treeH, 3);
    const forestCrest = p.treeY + 0.50 * p.treeH;
    assert.ok(forestCrest > p.mountainY + p.mountainH * 0.12 && forestCrest < p.lakeY);
    assert.ok(p.lakeY < 625);
  }
});

test('the selected panorama is cached, resists musical jitter, and responds to moonlight', () => {
  const requested = [];
  const exposure = [];
  globalThis.Image = class {
    complete = true;
    naturalWidth = 2172;
    naturalHeight = 724;
    set src(value) { requested.push(value.split('/').pop()); }
  };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {}, fillRect() {} }) }) };
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() {}, translate() {}, scale() {},
    drawImage(...args) { exposure.push({ args, alpha: this.globalAlpha }); },
  };
  const seed = 3861359950;
  assert.equal(tetonMassifForSong(seed), 'teton-massif.webp');
  assert.equal(tetonMassifForSong(seed + 1), 'teton-north.webp');
  preloadTetonRange(seed);
  preloadTetonRange(seed);
  assert.deepEqual(requested, ['teton-massif.webp', 'lodgepole-foothills.webp']);
  const layout = tetonLayout(stage, 625, 3840, 0);
  assert.ok(Math.abs(layout.mountainY - tetonLayout(stage, 625, 3840, 1).mountainY) < 3);
  drawTetonMassif(ctx, layout, seed, 0);
  const day = exposure.at(-1).alpha;
  ctx.globalAlpha = 1;
  drawTetonMassif(ctx, layout, seed, 1);
  assert.ok(exposure.at(-1).alpha > day);
  assert.equal(exposure.length, 4);
  assert.ok(exposure.every(call => call.args.length === 5), 'whole panorama blits');
  drawLodgepoleSpur(ctx, stage.width, layout);
  assert.ok(exposure.length <= 6, 'at most two woodland plates cover the stage');
  preloadTetonRange(seed + 1);
  assert.deepEqual(requested, ['teton-massif.webp', 'lodgepole-foothills.webp', 'teton-north.webp']);
});
