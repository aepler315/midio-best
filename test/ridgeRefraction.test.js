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
  const strokes = [];
  const stops = [];
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() {}, beginPath() {},
    createLinearGradient() {
      return { addColorStop(_, color) { stops.push(Number(color.split(',').at(-1).slice(0, -1))); } };
    },
    moveTo(x, y) { points.push([x, y]); },
    lineTo(x, y) { points.push([x, y]); },
    stroke() { strokes.push(this.lineWidth); },
  };
  const points = [];
  for (const pan of [0, -50]) {
    points.length = 0;
    const layout = { mountainX: pan, mountainY: 90, mountainW: 768, mountainH: 256 };
    drawRidgeRefraction(ctx, image, layout, [0.3, 0.7], '#c3d3e0', 12, { shimmerPhase: 1 }, 1, false);
    for (const [x, y] of points) {
      const top = 90 + (x - pan < 384 ? 64 : 128);
      assert.ok(Math.abs(y - top) < 4, 'light stays on the photographic edge');
    }
  }
  assert.deepEqual(strokes, [9, 4.5, 1.9, 9, 4.5, 1.9]);
  assert.equal(reads, 1);

  const layout = { mountainX: 0, mountainY: 90, mountainW: 768, mountainH: 256 };
  stops.length = 0;
  strokes.length = 0;
  drawRidgeRefraction(ctx, image, layout, [1, 1], '#c3d3e0', 12, { shimmerPhase: 1 }, 1, false);
  const bright = Math.max(...stops);
  assert.ok(bright > 0.4 && Math.min(...stops) < 0.05, 'light reaches a peak while leaving gaps');

  stops.length = 0;
  strokes.length = 0;
  drawRidgeRefraction(ctx, image, layout, [1, 1], '#c3d3e0', 12, { shimmerPhase: 1 }, 1, true);
  assert.deepEqual(strokes, [1.35]);
  assert.ok(Math.max(...stops) < bright * 0.5);
});
