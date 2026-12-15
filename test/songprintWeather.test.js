import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WeatherDirector } from '../src/sim/WeatherDirector.js';

function descriptor({ transpose = 0, startSeconds = 0 } = {}) {
  const slices = 40;
  const chroma = new Float32Array(slices * 12).fill(-4 / 11);
  const tone = new Float32Array(slices * 3);
  for (let i = 0; i < slices; i++) {
    const cold = i < 20;
    chroma[i * 12 + ((cold ? 6 : 2) + transpose) % 12] = 4;
    tone.set([cold ? 9 : -3, cold ? 3 : -7, i >= 10 && i < 20 ? 7 : -6], i * 3);
  }
  return {
    version: 2, slices, sliceSeconds: 1, lastFraction: 1, durationSeconds: 40, startSeconds,
    chroma, tone, keyAngle: (2 * Math.PI * ((7 * transpose) % 12)) / 12,
  };
}

function at(weather, songSec, options = {}) {
  weather.update(songSec * 1000, 1 / 60, { songSec, energySlow: 0.9, ...options });
  const { groundCover, rainAccum01, dryness01, ...sky } = weather.state;
  return sky;
}

test('Songprint harmonic passages and recording dynamics direct distinct skies', () => {
  const weather = new WeatherDirector();
  weather.setSongprint(descriptor());
  const storm = at(weather, 15);
  const clear = at(weather, 32);
  assert.equal(storm.songprintActive, true);
  assert.equal(storm.season, 'winter');
  assert.equal(storm.kind, 'snow');
  assert.equal(clear.season, 'summer');
  assert.ok(storm.cloud01 > clear.cloud01 + 0.2);
  assert.ok(storm.storm01 > clear.storm01 + 0.3);
  assert.ok(Math.abs(storm.windX - clear.windX) > 0.1);
  assert.ok(Math.abs(storm.moonX - clear.moonX) > 0.2);
  assert.notEqual(storm.seasonColorRgb, clear.seasonColorRgb);
});

test('a steady mid-heavy acoustic passage can clear without changing harmony', () => {
  const print = descriptor();
  for (let i = 0; i < 20; i++) print.tone.set([15, -23, 0], i * 3);
  const weather = new WeatherDirector();
  weather.setSongprint(print);
  const sky = at(weather, 8);
  assert.ok(sky.cloud01 < 0.35);
  assert.ok(sky.storm01 < 0.2);
  assert.ok(sky.kind !== 'rain' && sky.kind !== 'snow');
});

test('the Songprint sky follows playback, including a seek and silence trimmed from the print', () => {
  const seeking = new WeatherDirector();
  seeking.setSongprint(descriptor({ startSeconds: 3 }));
  assert.equal(at(seeking, 2).cloud01, 0);
  at(seeking, 35);
  seeking.seekTo();
  const untouched = new WeatherDirector();
  untouched.setSongprint(descriptor());
  assert.deepEqual(at(seeking, 18), at(untouched, 15));
  const coda = at(seeking, 18, { unravel: 1 });
  assert.equal(coda.intensity, 0);
  assert.equal(coda.storm01, 0);
  assert.equal(coda.seasonStrength01, 0);
});

test('playing a transposed composition preserves the relative Songprint sky', () => {
  const original = new WeatherDirector();
  const transposed = new WeatherDirector();
  original.setSongprint(descriptor());
  transposed.setSongprint(descriptor({ transpose: 4 }));
  const before = at(original, 19.7);
  const after = at(transposed, 19.7);
  assert.equal(before.season, after.season);
  assert.equal(before.kind, after.kind);
  for (const key of ['cloud01', 'storm01', 'windX', 'moonX', 'moonY']) {
    assert.ok(Math.abs(before[key] - after[key]) < 1e-6, key);
  }
});

test('stage cues follow the trimmed playhead, survive seeks and clear on song replacement', () => {
  const print = descriptor({ startSeconds: 3 });
  print.stage = {
    pan: new Float32Array(print.slices).fill(-1, 0, 15).fill(1, 15),
    spread: new Float32Array(print.slices).fill(0.75),
    burst: new Float32Array(print.slices).fill(0.5),
  };
  const weather = new WeatherDirector();
  weather.setSongprint(print);
  assert.equal(at(weather, 2).stereoPan, 0);
  const before = at(weather, 17.5);
  assert.equal(before.stereoPan, -1);
  assert.equal(before.stereoSpread, 0.75);
  assert.equal(before.spectralBurst, 0.5);
  assert.equal(at(weather, 18).stereoPan, 0);
  assert.equal(at(weather, 18.5).stereoPan, 1);
  assert.equal(at(weather, 18.5, { unravel: 1 }).spectralBurst, 0);
  weather.seekTo();
  assert.deepEqual(at(weather, 17.5), before);
  weather.setSongprint(descriptor());
  const legacy = at(weather, 17.5);
  assert.equal(legacy.stereoPan, 0);
  assert.equal(legacy.stereoSpread, 0);
  assert.equal(legacy.spectralBurst, 0);
});

test('an authored precipitation cue takes precedence until another playback position is selected', () => {
  const weather = new WeatherDirector();
  weather.setSongprint(descriptor());
  assert.equal(at(weather, 14).kind, 'snow');
  assert.equal(weather.cueKind(14000, 'embers'), true);
  for (let i = 1; i < 410; i++) at(weather, 14 + i / 60);
  assert.equal(weather.state.kind, 'embers');
  weather.seekTo();
  assert.equal(at(weather, 15).kind, 'snow');
  weather.setSongprint(null);
  assert.equal(at(weather, 15).songprintActive, false);
});
