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

test('the mix steers, opens and focuses the existing pair of searchlights', () => {
  const sky = new StageAtmosphere(4);
  function beams(options) {
    const result = [];
    const ctx = {
      save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {},
      moveTo(x, y) { result.push({ x, y, edges: [] }); },
      lineTo(x, y) {
        const beam = result.at(-1);
        beam.edges.push(Math.atan2(x - beam.x, beam.y - y));
      },
      createLinearGradient() { return { addColorStop() {} }; },
    };
    sky.drawBeams(ctx, { width: 1280, height: 720 }, 450, {
      timeMs: 3100, hue: 200, gain: 0.7, fullEffects: false, ...options,
    });
    return result.map(({ x, y, edges: [a, b] }) => ({ x, y, angle: (a + b) / 2, span: b - a }));
  }
  const idle = beams({});
  const right = beams({ stereoPan: 1 });
  const wide = beams({ stereoSpread: 1 });
  const focused = beams({ spectralBurst: 1 });
  assert.equal(idle.length, 2);
  for (let i = 0; i < 2; i++) {
    assert.equal(right[i].x, idle[i].x);
    assert.equal(right[i].y, idle[i].y);
    assert.ok(right[i].angle > idle[i].angle);
    assert.ok(focused[i].span > 0 && focused[i].span < idle[i].span);
  }
  assert.ok(wide[0].angle < idle[0].angle && wide[1].angle > idle[1].angle);
  assert.deepEqual(beams({ reducedFlash: true, stereoPan: 1, stereoSpread: 1, spectralBurst: 1 }),
    beams({ reducedFlash: true }));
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
