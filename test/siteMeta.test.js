// supermaudio.com's head: the tags a search result, a shared link or a
// phone's home screen reads, and the brand images they point at. Guards
// against a tag pointing at a file that was renamed or never committed,
// and against the committed PNGs drifting from their generator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { OUTPUTS } from '../tools/gen-brand-images.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const domain = readFileSync(path.join(root, 'CNAME'), 'utf8').trim();

function attr(selectorRe) {
  const m = html.match(selectorRe);
  return m ? m[1] : null;
}
const meta = (key) => attr(new RegExp(`<meta (?:name|property)="${key.replace(/[:.]/g, '\\$&')}" content="([^"]*)"`));

function pngSize(buf) {
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('the page has a description, theme colour and canonical URL on the live domain', () => {
  const description = meta('description');
  assert.ok(description && description.length >= 50 && description.length <= 160,
    `description should be 50-160 chars for search snippets, got ${description?.length}`);
  assert.match(meta('theme-color'), /^#[0-9a-f]{6}$/i);
  assert.equal(attr(/<link rel="canonical" href="([^"]+)"/), `https://${domain}/`);
});

test('every local icon the head links to exists, and PNG sizes match what they claim', () => {
  const links = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"[^>]*>/g)];
  assert.ok(links.length >= 3, 'svg icon, png icon and apple-touch-icon');
  for (const [tag, href] of links) {
    const file = path.join(root, href);
    assert.ok(existsSync(file), `${href} is linked but missing`);
    assert.ok(href.startsWith('./src/'), `${href} must live under src/ so the Pages build publishes it`);
    const sizes = tag.match(/sizes="(\d+)x(\d+)"/);
    if (href.endsWith('.png')) {
      const { width, height } = pngSize(readFileSync(file));
      assert.equal(width, height, `${href} should be square`);
      if (sizes) assert.deepEqual([width, height], [Number(sizes[1]), Number(sizes[2])]);
    }
  }
  assert.ok(html.includes('rel="apple-touch-icon" href="./src/ui/brand/icon-180.png"'));
});

test('the link preview card is an absolute URL on the live domain, 1200x630 as declared', () => {
  assert.equal(meta('og:url'), `https://${domain}/`);
  assert.equal(meta('twitter:card'), 'summary_large_image');
  for (const key of ['og:title', 'og:description', 'og:image:alt']) assert.ok(meta(key), `${key} missing`);
  const image = meta('og:image');
  const prefix = `https://${domain}/`;
  assert.ok(image.startsWith(prefix), 'chat apps and social sites need an absolute image URL');
  const file = path.join(root, image.slice(prefix.length));
  assert.ok(existsSync(file), `${image} has no committed file`);
  const { width, height } = pngSize(readFileSync(file));
  assert.deepEqual([width, height], [Number(meta('og:image:width')), Number(meta('og:image:height'))]);
  assert.deepEqual([width, height], [1200, 630]);
});

/** Decoded scanlines of a PNG (filter bytes included). Compared instead of
 *  file bytes because zlib builds differ across Node versions. */
function pngPixels(buf) {
  const idat = [];
  for (let o = 8; o < buf.length;) {
    const len = buf.readUInt32BE(o);
    if (buf.toString('ascii', o + 4, o + 8) === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  return inflateSync(Buffer.concat(idat));
}

test('committed brand PNGs match what tools/gen-brand-images.mjs renders', () => {
  for (const [name, render] of Object.entries(OUTPUTS)) {
    const committed = pngPixels(readFileSync(path.join(root, 'src/ui/brand', name)));
    const fresh = pngPixels(render().png());
    assert.equal(fresh.length, committed.length, `${name} changed size`);
    let worst = 0;
    for (let i = 0; i < fresh.length; i++) worst = Math.max(worst, Math.abs(fresh[i] - committed[i]));
    // One level of slack for last-bit float differences between engines.
    assert.ok(worst <= 1, `${name} is stale (max channel diff ${worst}): run node tools/gen-brand-images.mjs`);
  }
});
