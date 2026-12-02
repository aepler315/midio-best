import test from 'node:test';
import assert from 'node:assert/strict';
import { songprintTerrainProfile } from '../src/world/SongprintTerrain.js';

function descriptor(notes, { transpose = 0, lastFraction = 1 } = {}) {
  const chroma = new Float32Array(notes.length * 12).fill(-0.3);
  for (let i = 0; i < notes.length; i++) chroma[i * 12 + (notes[i] + transpose) % 12] = 3.3;
  return {
    slices: notes.length,
    lastFraction,
    chroma,
    keyAngle: 2 * Math.PI * ((transpose * 7) % 12) / 12,
  };
}

test('Songprint gives each composition repeatable terrain with distinct harmonic contours', () => {
  const original = songprintTerrainProfile(descriptor([0, 2, 7, 11, 2, 7]));
  const replay = songprintTerrainProfile(descriptor([0, 2, 7, 11, 2, 7]));
  const other = songprintTerrainProfile(descriptor([0, 0, 0, 0, 9, 9]));

  assert.deepEqual(replay, original);
  assert.notEqual(original.seed, other.seed);
  assert.ok(original.cadence > other.cadence + 0.25);
  assert.ok(Math.abs(original.silhouette - other.silhouette) > 0.15);
  assert.ok(Number.isInteger(original.seed) && original.seed >= 0 && original.seed <= 0xffffffff);
});

test('transposition, lead-in padding, and a tiny last slice preserve the terrain shape', () => {
  const notes = [0, 2, 7, 11, 2, 7];
  const original = songprintTerrainProfile(descriptor(notes));
  const padded = songprintTerrainProfile({ ...descriptor(notes, { transpose: 4 }), startSeconds: 2.4 });
  const tinyTail = songprintTerrainProfile(descriptor([...notes, 9], { lastFraction: 0.002 }));

  assert.equal(padded.seed, original.seed);
  for (const field of ['phase', 'silhouette', 'relief', 'cadence']) {
    assert.ok(Math.abs(padded[field] - original[field]) < 1e-9, field);
    assert.ok(Math.abs(tinyTail[field] - original[field]) < 0.005, field);
  }
});

test('a descriptor without usable harmony leaves terrain selection to the existing seed', () => {
  const silent = { ...descriptor([0]), chroma: new Float32Array(12) };
  const damaged = descriptor([0]);
  damaged.chroma[3] = NaN;

  assert.equal(songprintTerrainProfile(null), null);
  assert.equal(songprintTerrainProfile(silent), null);
  assert.equal(songprintTerrainProfile(damaged), null);
});
