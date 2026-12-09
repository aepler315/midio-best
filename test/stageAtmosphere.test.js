import test from 'node:test';
import assert from 'node:assert/strict';
import { StageAtmosphere } from '../src/render/StageAtmosphere.js';

test('dense kicks leave time for each light accent to fade', () => {
  const atmosphere = new StageAtmosphere(1);
  atmosphere.onKick(1000, 1);
  const firstBank = atmosphere.pulseBank;
  assert.equal(atmosphere.pulseAt(999), 0);
  assert.equal(atmosphere.pulseAt(1032), 1);

  atmosphere.onKick(1125, 1);
  atmosphere.onKick(1250, 1);
  assert.equal(atmosphere.pulseBank, firstBank);
  assert.equal(atmosphere.pulseAt(1300), 0);

  atmosphere.onKick(1500, 0.8);
  assert.notEqual(atmosphere.pulseBank, firstBank);
  assert.equal(atmosphere.pulseAt(1532), 0.8);
});

test('reduced-flash mode and seeking suppress an in-flight accent', () => {
  const atmosphere = new StageAtmosphere(1);
  atmosphere.onKick(1500, 1);
  assert.equal(atmosphere.pulseAt(1532, true), 0);
  atmosphere.reset();
  assert.equal(atmosphere.pulseAt(1532), 0);
  atmosphere.onKick(250, 0.5);
  assert.equal(atmosphere.pulseAt(282), 0.5);
});

test('basin mist thickens in overcast and stays still in reduced-flash mode', () => {
  const sky = new StageAtmosphere(41);
  sky.onKick(1000, 1);
  function capture(timeMs, { reducedFlash = false, fullEffects = true, cloud = 0, storm = 0 } = {}) {
    const positions = [];
    const strokes = [];
    const ctx = {
      save() {}, restore() {}, scale() {}, fillRect() {},
      translate(...xy) { positions.push(xy); },
      createRadialGradient() { return { addColorStop: (...stop) => strokes.push(stop) }; },
    };
    sky.drawBasinMist(ctx, { width: 1280, height: 720 }, 450, {
      timeMs, hue: 230, gain: 0.8, reducedFlash, fullEffects, cloud, storm,
    });
    return { positions, strokes };
  }
  const calm = capture(1032);
  const cloudy = capture(1032, { cloud: 0.9, storm: 0.7 });
  assert.equal(calm.positions.length, 9);
  assert.match(calm.strokes[0][1], /^hsl/);
  const alpha = hsl => Number(hsl.split('/ ')[1].slice(0, -1));
  assert.ok(alpha(cloudy.strokes[0][1]) > alpha(calm.strokes[0][1]));
  assert.notDeepEqual(calm.positions, capture(4600).positions);
  assert.deepEqual(capture(1032, { reducedFlash: true }), capture(4600, { reducedFlash: true }));
  assert.equal(capture(1032, { fullEffects: false }).positions.length, 1);
});
