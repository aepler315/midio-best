import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackdropLayout, titleView, trioLayout, STAR_COUNT, NEBULA_COUNT } from '../src/ui/TitleBackdrop.js';

test('backdrop layout is deterministic for a given seed', () => {
  const a = buildBackdropLayout(1, 1280, 720);
  const b = buildBackdropLayout(1, 1280, 720);
  assert.equal(a.stars.length, STAR_COUNT);
  assert.equal(a.nebulae.length, NEBULA_COUNT);
  assert.deepEqual(a, b, 'same seed must produce the identical composition');
});

test('different seeds produce different compositions', () => {
  const a = buildBackdropLayout(1, 1280, 720);
  const b = buildBackdropLayout(2, 1280, 720);
  assert.notDeepEqual(a.stars, b.stars, 'different seeds should scatter stars differently');
});

test('stars fill the entire stage, including behind the trio', () => {
  const { stars } = buildBackdropLayout(7, 1280, 720);
  let low = 0, high = 0;
  for (const s of stars) {
    assert.ok(s.x >= 0 && s.x <= 1280, `star x out of range: ${s.x}`);
    assert.ok(s.y >= 0 && s.y <= 720, `star y out of range: ${s.y}`);
    assert.ok(s.r > 0, 'star radius must be positive');
    if (s.y > 720 * 0.65) low++;
    if (s.y < 720 * 0.35) high++;
  }
  assert.ok(low >= 12, `expected stars in the lower sky, got ${low}`);
  assert.ok(high >= 12, `expected stars in the upper sky, got ${high}`);
});

test('the loading fallback uses faint warm dust and cool reflection clouds', () => {
  const { nebulae } = buildBackdropLayout(3, 1280, 720);
  for (const n of nebulae) {
    assert.ok([34, 209].includes(n.hue), `unexpected nebula hue: ${n.hue}`);
    assert.ok(n.alpha > 0 && n.alpha <= 0.12, `nebula should be a faint wash, got alpha ${n.alpha}`);
  }
});

test('the trio stands below the title and file prompt', () => {
  const w = 1280, h = 720;
  const t = trioLayout(w, h);
  for (const [name, p] of Object.entries(t)) {
    assert.ok(p.y > h * 0.64, `${name} y=${p.y} should sit below the title card`);
    assert.ok(p.x > 0 && p.x < w, `${name} x out of range`);
    assert.ok(p.scale > 1, `${name} should read as a stage figure, not a pin`);
  }
  // Spread across the stage, not stacked on the card's center.
  assert.ok(t.broshi.x < w * 0.35, 'Broshi stage-left');
  assert.ok(t.midasus.x > w * 0.65, 'Midasus stage-right');
});

test('the preview keeps its proportions and the cast clear of the controls across screen shapes', () => {
  for (const [w, h] of [[390, 844], [768, 1024], [844, 390], [1280, 720], [2560, 1080]]) {
    const view = titleView(w, h);
    assert.ok(Math.abs(view.width / view.height - w / h) < 1e-6);
    const { midio, broshi, midasus } = trioLayout(view.width, view.height);
    assert.ok(midio.y - 62 * midio.scale > 0.5 * view.height);
    assert.ok(midasus.y + 9 * midasus.scale < broshi.y);
    assert.ok(broshi.y < 0.83 * view.height);
    assert.ok(broshi.x - 48 * broshi.scale > 0);
    assert.ok(midasus.x + 13 * midasus.scale < view.width);
  }
});
