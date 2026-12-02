import test from 'node:test';
import assert from 'node:assert/strict';
import { drawRingSystem } from '../src/render/StellarSystem.js';

test('resolved moons move through conjunction and the giant occludes the far orbit', (t) => {
  const requests = [];
  const original = globalThis.Image;
  t.after(() => {
    if (original === undefined) delete globalThis.Image;
    else globalThis.Image = original;
  });
  globalThis.Image = class {
    constructor() { requests.push(this); }
  };
  const draws = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, fill() {},
    globalAlpha: 1,
    createRadialGradient() { return { addColorStop() {} }; },
    arc(x, y) { draws.push({ body: 'moon', x, y }); },
    ellipse() { draws.push({ body: 'disc', alpha: this.globalAlpha }); },
    drawImage(image) { draws.push({ body: 'giant', image, alpha: this.globalAlpha }); },
  };
  assert.equal(drawRingSystem(ctx, 300, 100, 20, 0), false);
  assert.deepEqual(draws, []);
  const [giant] = requests;
  Object.assign(giant, { complete: true, naturalWidth: 1024, naturalHeight: 512 });
  assert.equal(drawRingSystem(ctx, 300, 100, 20, 0), true);
  assert.deepEqual(draws.map(d => d.body), ['moon', 'disc', 'giant', 'moon']);
  const firstPosition = draws[0];
  draws.length = 0;
  drawRingSystem(ctx, 300, 100, 20, 145, 0.35);
  assert.deepEqual(draws.map(d => d.body), ['moon', 'moon', 'disc', 'giant']);
  assert.equal(draws[2].alpha, 1);
  assert.equal(draws[3].alpha, 1);
  assert.notDeepEqual(draws[0], firstPosition);
  assert.equal(requests.length, 1);
});
