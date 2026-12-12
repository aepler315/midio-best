import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Role } from '../src/core/NoteEvent.js';
import { PerformanceScore } from '../src/sim/PerformanceScore.js';

function concert(seed = 77, sparse = false) {
  const timeline = sparse ? [] : Array.from({ length: 800 }, (_, i) => ({
    tMs: 112 + i * 250, vel: (i % 4 === 0) ? 0.96 : 0.65, kick: !(i % 2),
    role: i % 2 ? Role.MELODY : Role.RHYTHM,
  }));
  const sections = ['intro', 'chorus', 'verse', 'chorus', 'verse', 'chorus', 'outro'].map((kind, i) =>
    ({ startMs: i * 26000, endMs: (i + 1) * 26000, kind, label: kind, relEnergy01: 0.5 }));
  return new PerformanceScore({ timeline, sections, climaxMs: 175000, durationMs: 200000,
    seed, leadFilter: n => n.role === Role.MELODY });
}

test('the exchange score is deterministic and samples the same pose after a backward seek', () => {
  const score = concert();
  const scene = score.scenes.find(s => s.back);
  assert.ok(scene);
  assert.deepEqual(score.scenes, concert().scenes);
  assert.notDeepEqual(score.scenes, concert(109).scenes);
  const t = (scene.out.tMs + scene.out.endMs) / 2;
  const apex = score.at(t);
  assert.equal(apex.exchange, 0.5);
  assert.equal(apex.clearance, 1);
  assert.equal(score.at(scene.out.endMs).exchange, 1);
  assert.equal(score.at(scene.back.endMs).exchange, 0);
  assert.deepEqual(score.at(t), apex);
});

test('every vault has two real marks per arc and no conflicting reservation', () => {
  const score = concert();
  const attacks = new Set(score.attacks.map(n => n.tMs));
  let prev = 0;
  for (const scene of score.scenes) {
    assert.ok(scene.tMs > prev);
    prev = scene.endMs;
    for (const arc of [scene.out, scene.back].filter(Boolean)) {
      assert.ok(attacks.has(arc.tMs) && attacks.has(arc.endMs));
      assert.ok(arc.endMs - arc.tMs >= 850 && arc.endMs - arc.tMs <= 1350);
    }
  }
  assert.equal(concert(77, true).scenes.length, 0);
});

test('returning choruses deepen the shared leap while the climax retains its own cue', () => {
  const score = concert();
  const ensemble = score.scenes.filter(s => !s.back);
  assert.deepEqual(ensemble.map(s => s.out.height), [260, 285, 310]);
  for (const [i, ms] of [26000, 78000, 130000].entries()) {
    assert.equal(score.at(ms).reprise, i);
  }
  const finale = ensemble.at(-1).out;
  assert.equal(score.at((finale.endMs + finale.tMs) / 2).climax, 1);
});
