import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawRidgeRefraction } from '../src/render/RidgeRefraction.js';

test('refracted light follows the loaded mountain across a camera pan', t => {
  let reads = 0;
  const surface = {
    getContext: () => ({
      drawImage() {},
      getImageData(x, y, w, h) {
        reads++;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let col = 0; col < w; col++) {
          const top = col < w / 2 ? h / 4 : h / 2;
          for (let row = top; row < h; row++) data[(row * w + col) * 4 + 3] = 255;
        }
        return { data };
      },
    }),
  };
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => surface } });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
  });
  const image = { naturalWidth: 384, naturalHeight: 128 };
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, closePath() {}, fill() {},
    createLinearGradient() { return { addColorStop() {} }; },
    lineTo(x, y) { points.push([x, y]); },
  };
  const points = [];
  for (const pan of [0, -50]) {
    points.length = 0;
    const layout = { mountainX: pan, mountainY: 90, mountainW: 768, mountainH: 256 };
    drawRidgeRefraction(ctx, image, layout, [0.3, 0.7], '#c3d3e0', 12, { shimmerPhase: 1 }, 1, false);
    for (const [x, y] of points.slice(0, -1)) {
      const top = 90 + (x - pan < 384 ? 64 : 128);
      assert.ok(Math.abs(y - top) < 4, 'light stays on the photographic edge');
    }
  }
  assert.equal(reads, 1);
});
