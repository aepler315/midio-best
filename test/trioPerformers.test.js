import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Conductor } from '../src/core/Conductor.js';
import { Role } from '../src/core/NoteEvent.js';
import { Broshi, broshiStride } from '../src/sim/Broshi.js';
import { Midasus } from '../src/sim/Midasus.js';

const midio = { screenX: 240, y: 0, groundY: 625 };
const dt = 1 / 120;

test('the two ground spikes trade stance and recovery without sliding forward', () => {
  let last = broshiStride(0, 0, 1);
  for (let i = 1; i < 100; i++) {
    const feet = broshiStride(i / 100, 0, 1);
    const planted = i < 50 ? 'front' : 'rear';
    assert.equal(feet[planted].y, 0);
    if (i !== 50) {
      assert.ok(feet[planted].x < last[planted].x);
      assert.ok(feet[planted === 'front' ? 'rear' : 'front'].y < 0);
    }
    last = feet;
  }
  const tucked = broshiStride(0.2, 1, 1);
  assert.ok(tucked.front.y < 0 && tucked.rear.y < 0);
});

test('Broshi follows the ground under his own feet and leaves world-fixed dust on landing', () => {
  const conductor = new Conductor();
  conductor.load({ timeline: [{ tMs: 500, role: Role.BASS, pitch: 35, vel: 0.95 }] });
  const runner = new Broshi(conductor, null, { hopFilter: e => e.role === Role.BASS });
  const terrain = { heightAt: x => 570 + x * 0.05 };
  let peak = 0, compressed = false, dust = false;
  for (let t = 0; t <= 850; t += 5) {
    conductor.dispatchUpTo(t);
    const x = t * 0.22;
    runner.update(t, 0.005, midio, null, x, 625, 0, { beatPeriodMs: 500 }, terrain);
    peak = Math.max(peak, runner.hopY);
    assert.equal(runner.groundY, terrain.heightAt(x - midio.screenX + runner.renderX));
    if (t > 605 && runner.squashY < 0.94) compressed = true;
    if (t > 605 && runner.trail.active.length >= 8) dust = true;
  }
  assert.ok(peak > 35 && compressed && dust);
  runner.dispose();
});

test('only a planned overtake may enter the landing lane and flatten a concurrent bass hop', () => {
  const conductor = new Conductor();
  conductor.load({ timeline: [{ tMs: 200, role: Role.BASS, pitch: 35, vel: 0.9 }] });
  const b = new Broshi(conductor, null, { hopFilter: e => e.role === Role.BASS });
  conductor.dispatchUpTo(0);
  b.update(0, dt, midio, null, 0, 625, 0, { trailX: 240, phase: 0 });
  assert.ok(b.renderX > 400);
  b.update(200, dt, midio, null, 40, 625, 0, { passingX: 240, midAirClearance: 1 });
  assert.equal(b.renderX, 240);
  assert.equal(b.hopY, 0);
  b.dispose();
});

test('a flourish cannot invert Broshi in the air or keep turning him on touchdown', () => {
  const conductor = new Conductor();
  conductor.load({ timeline: [] });
  const runner = new Broshi(conductor, null);
  let banked = false;
  for (let ms = 0; ms <= 600; ms += 5) {
    runner.update(ms, 0.005, midio, null, ms * 0.22, 625, 0, { discCue: ms === 0 });
    if (runner.hopY < 1) assert.ok(Math.abs(runner.pitch) < 0.001);
    if (Math.abs(runner.pitch) > 0.01) banked = true;
    assert.ok(Math.abs(runner.pitch) < Math.PI / 12);
  }
  assert.ok(banked);
  runner.dispose();
});

test('Midasus anticipates on the heard clock, sustaining a held pitch until the next dart', () => {
  const notes = [
    { tMs: 600, durMs: 2000, role: Role.MELODY, pitch: 75, vel: 0.8 },
    { tMs: 3000, durMs: 80, role: Role.MELODY, pitch: 48, vel: 0.75 },
  ];
  const star = new Midasus(notes, midio, { groundY: 625 });
  star.visualLagMs = 180;
  star.update(620, dt);
  assert.equal(star.i, 0);
  star.update(650, dt);
  assert.equal(star.i, 1);
  assert.equal(star.pulse, 1);
  star.update(780, dt);
  assert.ok(star.pulse > 1.5);
  for (let t = 790; t < 2440; t += 10) star.update(t, 0.01);
  assert.ok(star.rest < 0.05);
  assert.ok(star.p.y < 260, 'the low note 700ms ahead must not steal the current high note');
});

test('a sustained chord bends the flight even when there is no clean melody', () => {
  const chord = pitch => new Midasus([
    { tMs: 0, durMs: 1000, role: Role.PAD, pitch: 60, vel: 0.7 },
    { tMs: 1000, durMs: 1000, role: Role.PAD, pitch, vel: 0.8 },
  ], midio, { groundY: 625 });
  const up = chord(67), down = chord(53);
  for (let t = 0; t < 1700; t += 10) {
    up.update(t, 0.01);
    down.update(t, 0.01);
  }
  assert.ok(down.p.y > up.p.y + 35);
});

test('dense notes, a moving moon and disc turns preserve the star and her satellite slots', () => {
  const notes = Array.from({ length: 110 }, (_, i) => ({
    tMs: i * 110, durMs: 250, pitch: 54 + i * 7 % 23, vel: 1, role: Role.MELODY,
  }));
  const star = new Midasus(notes, midio, { groundY: 625 });
  for (let i = 0; i < 1440; i++) {
    const u = i / 1440;
    const celestial = { x: 1280 - 1100 * u, y: 470 - 370 * Math.sin(Math.PI * u), radius: 94, alpha: 1 };
    const e = {
      x: 550, y: 245, midioDrawX: 260 + 172 * Math.sin(u * Math.PI) ** 2,
      broshiX: 510, broshiY: 525, discCue: i % 500 === 0, swell: 1.22, celestial,
    };
    star.update(i * dt * 1000, dt, 0, e);
    const { x, y } = star.p;
    assert.ok(star.coreRadius <= 52 && y > 150 && x < 1180);
    assert.ok(Math.hypot(x - celestial.x, y - celestial.y) > celestial.radius + 80);
    assert.ok(x - e.midioDrawX >= 144);
    assert.ok(Math.hypot(x - e.broshiX, y - e.broshiY) > 118);
    for (const s of star.babies.stars) assert.ok(Math.hypot(s.x - x, s.y - y) > star.coreRadius + 6);
  }
});

test('changing particle budgets leaves seeded choreography intact', () => {
  const notes = Array.from({ length: 12 }, (_, i) => ({
    tMs: i * 1260, durMs: 90, role: Role.MELODY, vel: 0.96, pitch: 54 + i,
  }));
  const perform = (particleMul) => {
    const conductor = new Conductor();
    conductor.load({ timeline: notes });
    const runner = new Broshi(conductor, null, { seed: 92 });
    const star = new Midasus(notes, midio, { seed: 123, groundY: 625 });
    const poses = [];
    for (let ms = 0; ms < 15000; ms += 10) {
      conductor.dispatchUpTo(ms);
      runner.update(ms, 0.01, midio, null, ms * 0.22, 625, 0.7, null, null, particleMul);
      star.update(ms, 0.01, 0.7, null, particleMul);
      if (ms % 100 === 0) poses.push([runner.renderX, runner.bodyRoll, star.p.x, star.p.y, star.rollExtra]);
    }
    runner.dispose();
    return poses;
  };
  assert.deepEqual(perform(1), perform(0.25));
});
