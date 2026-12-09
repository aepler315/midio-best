import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  drawLakeReflection, drawLodgepoleSpur, drawTetonGround, drawTetonMassif, drawTetonMidrange,
  preloadTetonRange, tetonLayout,
} from '../src/render/TetonRange.js';

const stage = { width: 1280, height: 720 };

test('visible alpine tiles continue across long trips in both directions', () => {
  const profile = { seed: 1098451, phase: 0.4, silhouette: 0.7, relief: 0.6, cadence: 0.5 };
  const first = tetonLayout(stage, 625, 0, 0, profile);
  const last = tetonLayout(stage, 625, 1e8, 0, profile);
  const before = tetonLayout(stage, 625, -1e8, 0, profile);
  for (const key of ['massif', 'midrange', 'woodland']) {
    for (const stageLayout of [first, last, before]) {
      const tiles = stageLayout[key].tiles;
      assert.ok(tiles.length > 0 && tiles.length <= 4);
      assert.ok(tiles[0].x <= 0);
      assert.ok(tiles.at(-1).x + tiles.at(-1).width >= stage.width);
      for (let i = 1; i < tiles.length; i++) {
        assert.ok(Math.abs(tiles[i].x - tiles[i - 1].x - tiles[i - 1].width) < 1e-6);
      }
    }
    assert.ok(last[key].tiles[0].index > first[key].tiles[0].index + 100);
    assert.ok(before[key].tiles[0].index < first[key].tiles[0].index - 100);
  }
  assert.ok(last.woodland.scroll > last.midrange.scroll && last.midrange.scroll > last.massif.scroll);
});

test('Songprint keeps a skyline reproducible and varies nearby tiles without jitter', () => {
  const profile = { seed: 1098451, phase: 0.4, silhouette: 0.7, relief: 0.6, cadence: 0.5 };
  const at = (worldX, terrain = profile) => tetonLayout(stage, 625, worldX, 0, terrain).massif;
  const near = at(92000);
  assert.deepEqual(near, at(92000));
  assert.notDeepEqual(near, at(92000, { ...profile, seed: 1088 }));
  for (const tile of near.tiles) {
    const next = at(92001).tiles.find(({ index }) => index === tile.index);
    assert.ok(next);
    assert.equal(next.variant, tile.variant);
    assert.equal(next.width, tile.width);
    assert.ok(next.x < tile.x && tile.x - next.x < 0.2);
  }
  const variants = new Set();
  for (let x = 0; x < 400_000; x += 10_000) {
    for (const tile of at(x).tiles) variants.add(tile.variant);
  }
  assert.ok(variants.size >= 3);
});

test('the foreground hills sit between the massif and the lake', () => {
  const first = tetonLayout(stage, 625, 0);
  const later = tetonLayout(stage, 625, 1000);
  const movement = key => later[key].scroll - first[key].scroll;
  assert.ok(movement('massif') > 0);
  assert.ok(movement('woodland') > movement('midrange') && movement('midrange') > movement('massif'));
  const [wood] = first.woodland.tiles;
  const [mid] = first.midrange.tiles;
  const [massif] = first.massif.tiles;
  const forestCrest = wood.y + 0.50 * wood.height;
  const midCrest = mid.y + 0.54 * mid.height;
  assert.ok(massif.y + massif.height * 0.2 < midCrest && midCrest < forestCrest);
  assert.ok(forestCrest < first.lakeY && first.lakeY < 625);
});

test('lake glints follow the celestial and respond gently to bass in reduced-flash mode', () => {
  const layout = tetonLayout(stage, 625, 0);
  const capture = ({ xFrac = 0.3, visibility = 1, energy = 0, time = 0, reducedFlash = false } = {}) => {
    const strokes = [];
    const alphaStack = [];
    let points;
    const ctx = {
      globalAlpha: 0.8,
      save() { alphaStack.push(this.globalAlpha); },
      restore() { this.globalAlpha = alphaStack.pop(); },
      translate() {}, scale() {}, drawImage() {},
      createLinearGradient() { return { addColorStop() {} }; },
      beginPath() { points = []; },
      moveTo(x, y) { points.push([x, y]); },
      lineTo(x, y) { points.push([x, y]); },
      stroke() { strokes.push({ points, alpha: this.globalAlpha }); },
    };
    drawLakeReflection(ctx, layout, 1, { xFrac, color: '#d2e0f4', visibility, energy, time, reducedFlash });
    assert.equal(ctx.globalAlpha, 0.8);
    return strokes;
  };
  assert.deepEqual(capture({ visibility: 0 }), []);
  const quiet = capture();
  const loud = capture({ energy: 1 });
  assert.ok(quiet.length > 0 && loud[0].alpha > quiet[0].alpha * 2);
  assert.ok(quiet.every(({ points }) => points.every(([x, y]) => x < stage.width / 2 && y > layout.lakeY)));
  const shifted = capture({ xFrac: 0.7 });
  assert.ok(shifted.every(({ points }) => points.every(([x]) => x > stage.width / 2)));

  const still = capture({ energy: 1, reducedFlash: true });
  assert.deepEqual(still, capture({ energy: 1, reducedFlash: true, time: 7 }));
  assert.ok(still[0].alpha < loud[0].alpha * 0.6);
});

test('the reflected southeast skyline uses the same adjacent tiles and responds to moonlight', t => {
  const requested = [];
  const exposure = [];
  const previousImage = globalThis.Image;
  const previousDocument = globalThis.document;
  t.after(() => {
    globalThis.Image = previousImage;
    globalThis.document = previousDocument;
  });
  globalThis.Image = class {
    complete = true;
    get naturalWidth() { return this.filename === 'teton-massif.webp' ? 192 : 1200; }
    get naturalHeight() { return this.naturalWidth / 3; }
    set src(value) {
      this.filename = value.split('/').pop();
      requested.push(this.filename);
    }
  };
  const makePixels = (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) });
  globalThis.document = { createElement() {
    const canvas = {};
    canvas.getContext = () => ({
      drawImage(source) { canvas.source = source; canvas.filename = source.filename; },
      fillRect() {},
      getImageData(x, y, width, height) {
        const pixels = makePixels(width, height);
        for (let r = Math.floor(height * 0.54); r < height; r++) {
          for (let c = 0; c < width; c++) {
            const i = (r * width + c) * 4;
            pixels.data[i] = c;
            pixels.data[i + 3] = 255;
          }
        }
        return pixels;
      },
      createImageData: makePixels,
      putImageData(pixels) { canvas.pixels = pixels.data; },
    });
    return canvas;
  } };
  const alpha = [];
  const ctx = {
    globalAlpha: 1,
    save() { alpha.push(this.globalAlpha); }, restore() { this.globalAlpha = alpha.pop(); }, translate() {}, scale() {},
    drawImage(...args) { exposure.push({ args, alpha: this.globalAlpha }); },
  };
  preloadTetonRange();
  preloadTetonRange();
  const alpinePlates = ['teton-massif.webp', 'teton-midrange.webp', 'lodgepole-foothills.webp', 'teton-ground.webp'];
  assert.deepEqual(requested, alpinePlates);
  const layout = tetonLayout(stage, 625, 0, 0);
  assert.ok(layout.massif.tiles.length > 1);
  const displaced = tetonLayout(stage, 625, 0, 1);
  assert.ok(Math.abs(layout.massif.tiles[0].y - displaced.massif.tiles[0].y) < 3);
  drawTetonMassif(ctx, layout, 0);
  const dayShade = exposure.at(-1).alpha;
  exposure.length = 0;
  drawTetonMassif(ctx, layout, 1);
  assert.ok(exposure.at(-1).alpha > dayShade);
  const shades = exposure.filter(call => call.alpha < 1);
  const terrainTiles = exposure.filter(call => call.alpha === 1);
  assert.ok(terrainTiles.every(({ args }) => args.length === 5));
  const [neighbor, hero] = terrainTiles.map(({ args }) => args[0]);
  assert.equal(neighbor.height, hero.height);
  for (let y = 0; y < hero.height; y++) {
    const seam = (image, x) => image.pixels.slice((y * image.width + x) * 4, (y * image.width + x + 1) * 4);
    assert.deepEqual(seam(neighbor, neighbor.width - 1), seam(hero, 0));
  }
  const crest = u => {
    const x = Math.round(u * (hero.width - 1));
    for (let y = 0; y < hero.height; y++) {
      if (hero.pixels[(y * hero.width + x) * 4 + 3] >= 128) return y;
    }
    return hero.height;
  };
  assert.ok(crest(0.385) >= hero.height * 0.34, 'the geographic crest only nudges the photographed ridge');
  assert.ok(crest(0.385) + 4 < crest(0.20), 'Grand rises above Middle Teton');
  assert.ok(crest(0.477) + 2 < crest(0.54), 'Owen rises before the Teewinot saddle');
  assert.ok(crest(0.60) + 2 < crest(0.54), 'Teewinot rises on the other side of the saddle');

  exposure.length = 0;
  drawLakeReflection(ctx, layout, 1);
  assert.deepEqual(exposure.map(call => call.args), shades.map(call => call.args));

  function reflectedRows(time, reducedFlash = false) {
    exposure.length = 0;
    drawLakeReflection(ctx, layout, 1, { ripples: true, energy: 0.8, time, reducedFlash });
    return exposure.map(call => call.args);
  }
  const rows = reflectedRows(1);
  assert.ok(rows.length > layout.massif.tiles.length && rows.length <= 8 * layout.massif.tiles.length);
  assert.ok(rows.every(args => args.length === 9), 'the ripples use cropped rows from the actual plate');
  assert.deepEqual(rows, reflectedRows(1));
  assert.notDeepEqual(rows, reflectedRows(2));
  assert.deepEqual(reflectedRows(2, true), shades.map(call => call.args));

  exposure.length = 0;
  drawLodgepoleSpur(ctx, layout);
  assert.equal(exposure.length, layout.woodland.tiles.length);
  assert.ok(exposure.every(({ args }) => args[0].width === 1200), 'woodland keeps its tree detail');

  exposure.length = 0;
  drawTetonMidrange(ctx, layout, 1);
  assert.equal(exposure.length, 2 * layout.midrange.tiles.length);
  assert.equal(exposure[0].args[2], layout.midrange.tiles[0].y);
  assert.equal(exposure[0].args[0].width, 1200, 'the midrange keeps its rock texture');

  exposure.length = 0;
  const ridgePath = {};
  const clipped = [];
  ctx.clip = (path) => clipped.push(path);
  assert.equal(drawTetonGround(ctx, stage, 100, 625, 0, ridgePath), true);
  assert.deepEqual(clipped, [ridgePath]);
  assert.ok(exposure.length >= 2, 'the ground tiles span the entire stage');
  assert.ok(exposure.every(({ args }) => args[0].filename === 'teton-ground.webp'));
});
