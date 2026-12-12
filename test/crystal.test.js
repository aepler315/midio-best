import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crystalPose, crystalCut, drawCrystalWake, CRYSTAL_SCALE } from '../src/render/Crystal.js';
import { applyTransform } from '../src/render/MeshDrawer.js';
import { MIDIO_BODY } from '../src/render/meshes.js';
import { MidioPerformer } from '../src/sim/MidioPerformer.js';

test('a spin keeps the hub centered, including the edge-on instant of a somersault', () => {
  for (let i = 0; i <= 360; i += 5) {
    const pose = { midioDrawX: 200, midioY: 370, leanDeg: i,
      scaleX: 1, scaleY: Math.cos(i * Math.PI / 180) };
    const tr = crystalPose(pose, -3, 0, 1);
    const center = applyTransform(MIDIO_BODY.vertices[0], tr);
    assert.ok(Math.abs(center.x - 200) < 1e-6);
    assert.ok(Math.abs(center.y - (367 - 30 * tr.scaleY)) < 1e-6);
    assert.ok(tr.scaleY >= CRYSTAL_SCALE * 0.61);
  }
});

test('the iris and both tips stay registered while the single perimeter opens', () => {
  for (const pitch of [-1, 0, 1]) {
    for (const leadStrength of [0, 0.4, 1]) {
      for (const reward of [0, 0.7, 1]) {
        const cut = crystalCut({ leadStrength, leadPitch: pitch }, reward, 1);
        assert.equal(cut.vertices.length, 10);
        assert.equal(cut.edges, MIDIO_BODY.edges);
        for (const i of [0, 1, 6]) assert.equal(cut.vertices[i], MIDIO_BODY.vertices[i]);
        for (let i = 1; i <= 9; i++) {
          const a = cut.vertices[i], b = cut.vertices[(i % 9) + 1];
          const y = cut.vertices[0].y;
          assert.ok(a.x * (b.y - y) > b.x * (a.y - y), 'facets keep their winding');
        }
      }
    }
  }
});

test('a chord opens the prism once, on its strongest note, and releases on the heard clock', () => {
  const performer = new MidioPerformer(3);
  const tick = t => performer.update(t, 1 / 120,
    { leanDeg: 0, scaleX: 1, scaleY: 1, y: 400, renderY: 400, screenX: 200 },
    { airborne: false, beatPeriodMs: 500 }, { displayM: 1, streak: 0 });
  performer.visualLagMs = 40;
  performer.onLead({ tMs: 100, vel: 1, pitch: 88 });
  performer.onLead({ tMs: 103, vel: 0.6, pitch: 61 });
  tick(110);
  assert.equal(performer.leadStrength, 0);
  tick(140);
  assert.equal(performer.leadStrength, 1);
  assert.equal(performer.leadPitch, 1);
  tick(324);
  assert.ok(Math.abs(performer.leadStrength - Math.exp(-1)) < 1e-6);
});

test('the wake discards same-place and expired ghosts, even during a gold reward', () => {
  const frames = [85, 142, 165, 199, 200].map((y, i) =>
    ({ y, bornMs: i === 0 ? 0 : 290, scaleX: 1, scaleY: 1, rot: 0 }));
  const figure = { afterimages: frames, goldAfterimages: frames };
  for (const airborne of [true, false]) {
    let strokes = 0;
    const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
      closePath() {}, stroke() { strokes++; } };
    drawCrystalWake(ctx, figure, { airborne, midioDrawX: 230, midioY: 200 }, 192, 320);
    assert.equal(strokes, 2);
  }
});
