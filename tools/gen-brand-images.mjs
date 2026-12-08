// Generates the site's raster brand images: the home-screen icon and the
// link-preview card that supermaudio.com hands to chat apps and social sites.
//
//   node tools/gen-brand-images.mjs        writes src/ui/brand/*.png
//
// Pure Node (zlib only, no canvas or browser) so it runs anywhere the test
// suite runs, and deterministic: the same script always writes the same
// bytes. The art reuses the title screen's own language -- Midio's shard
// glyph (the .mascotShard clip-path in style.css), the --bg-void night, the
// --spec-gold / --spec-cool accents -- over a jagged night range in the
// spirit of the Teton backdrop. No text is drawn: link previews already show
// the page title and description beside the image.
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ---------- PNG encoding ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encode an RGB float image (0..1 per channel) as an 8-bit RGB PNG. */
export function encodePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      const d = row + 1 + x * 3;
      for (let c = 0; c < 3; c++) {
        raw[d + c] = Math.max(0, Math.min(255, Math.round(rgb[s + c] * 255)));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- drawing helpers ----------

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const BG_VOID = hex('#080e14');
const SKY_HIGH = hex('#0b1420');
const SKY_LOW = hex('#1b2a3a');
const GOLD_LIGHT = hex('#fcf0d8');
const GOLD = hex('#e4cba8');
const GOLD_DARK = hex('#976c4e');
const COOL = hex('#adc7d3');
const CORE = hex('#1e282e');

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Image {
  constructor(width, height, fill) {
    this.width = width;
    this.height = height;
    this.px = new Float64Array(width * height * 3);
    for (let i = 0; i < width * height; i++) this.px.set(fill, i * 3);
  }
  /** Blend colour `c` into pixel (x, y) with coverage `a`. */
  blend(x, y, c, a) {
    if (a <= 0 || x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    for (let k = 0; k < 3; k++) this.px[i + k] += (c[k] - this.px[i + k]) * Math.min(1, a);
  }
  /** Additive light, used for glows and stars. */
  add(x, y, c, a) {
    if (a <= 0 || x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    for (let k = 0; k < 3; k++) this.px[i + k] += c[k] * a;
  }
  png() { return encodePng(this.width, this.height, this.px); }
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Midio's shard, the same ten points as .mascotShard's clip-path.
const SHARD = [
  [0.5, 0], [0.72, 0.2], [0.8, 0.48], [0.66, 0.78], [0.62, 1],
  [0.5, 0.88], [0.38, 1], [0.34, 0.76], [0.2, 0.48], [0.28, 0.2],
];

/** Draw the shard in the box (x0, y0, w, h) with 4x4 supersampling, its
 *  165deg gold gradient, a soft warm glow and the dark core. */
function drawShard(img, x0, y0, w, h, { glow = 0.55 } = {}) {
  const pts = SHARD.map(([u, v]) => [x0 + u * w, y0 + v * h]);
  const cx = x0 + w / 2;
  const cy = y0 + h * 0.45;
  // Glow first, under the glyph.
  const glowR = Math.max(w, h) * 0.9;
  for (let y = Math.floor(cy - glowR); y <= Math.ceil(cy + glowR); y++) {
    for (let x = Math.floor(cx - glowR); x <= Math.ceil(cx + glowR); x++) {
      const d = Math.hypot(x - cx, y - cy) / glowR;
      if (d < 1) img.add(x, y, GOLD, glow * 0.22 * (1 - d) ** 2.2);
    }
  }
  // 165deg CSS gradient: direction vector (sin 165, -cos 165) in screen space.
  const ang = (165 * Math.PI) / 180;
  const gx = Math.sin(ang);
  const gy = -Math.cos(ang);
  const half = (Math.abs(w * gx) + Math.abs(h * gy)) / 2;
  const S = 4;
  for (let y = Math.floor(y0); y <= Math.ceil(y0 + h); y++) {
    for (let x = Math.floor(x0); x <= Math.ceil(x0 + w); x++) {
      let hits = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          if (pointInPolygon(x + (sx + 0.5) / S, y + (sy + 0.5) / S, pts)) hits++;
        }
      }
      if (!hits) continue;
      const t = clamp01(((x - (x0 + w / 2)) * gx + (y - (y0 + h / 2)) * gy) / (2 * half) + 0.5);
      const col = t < 0.42 ? mix(GOLD_LIGHT, GOLD, t / 0.42) : mix(GOLD, GOLD_DARK, (t - 0.42) / 0.58);
      img.blend(x, y, col, hits / (S * S));
    }
  }
  // Core: small dark disc with a warm halo, at 42% height like .mascotCore.
  const coreX = x0 + w / 2;
  const coreY = y0 + h * 0.42;
  const coreR = Math.max(1.5, w * 0.075);
  for (let y = Math.floor(coreY - coreR * 3); y <= Math.ceil(coreY + coreR * 3); y++) {
    for (let x = Math.floor(coreX - coreR * 3); x <= Math.ceil(coreX + coreR * 3); x++) {
      const d = Math.hypot(x + 0.5 - coreX, y + 0.5 - coreY);
      img.add(x, y, GOLD, 0.25 * Math.exp(-(((d - coreR) / coreR) ** 2)) * (d > coreR ? 1 : 0));
      img.blend(x, y, CORE, clamp01(coreR - d + 0.5));
    }
  }
}

/** A jagged ridge line: piecewise-linear peaks, deterministic per seed. */
function ridgeProfile(width, { seed, base, amp, peaks }) {
  const rnd = mulberry32(seed);
  // Alternate summit and saddle at strictly increasing x, so every flank
  // has a real slope (no knots stacked on one x, which reads as a cliff).
  const knots = [];
  const step = width / peaks;
  let x = -step;
  while (x < width + step) {
    knots.push([x, base - amp * (0.35 + 0.65 * rnd())]);
    x += step * (0.35 + rnd() * 0.3);
    knots.push([x, base - amp * (0.05 + 0.3 * rnd())]);
    x += step * (0.35 + rnd() * 0.3);
  }
  return (x) => {
    for (let i = 1; i < knots.length; i++) {
      if (x <= knots[i][0]) {
        const [xa, ya] = knots[i - 1];
        const [xb, yb] = knots[i];
        return ya + ((yb - ya) * (x - xa)) / (xb - xa || 1);
      }
    }
    return knots[knots.length - 1][1];
  };
}

function drawSky(img, { seed, starCount }) {
  const { width, height } = img;
  for (let y = 0; y < height; y++) {
    const c = mix(SKY_HIGH, SKY_LOW, (y / height) ** 1.6);
    for (let x = 0; x < width; x++) img.blend(x, y, c, 1);
  }
  const rnd = mulberry32(seed);
  for (let i = 0; i < starCount; i++) {
    const sx = rnd() * width;
    const sy = rnd() * height * 0.7;
    const r = 0.5 + rnd() * rnd() * 1.6;
    const b = 0.35 + rnd() * 0.65;
    const tint = rnd() < 0.3 ? GOLD : COOL;
    for (let y = Math.floor(sy - r * 3); y <= Math.ceil(sy + r * 3); y++) {
      for (let x = Math.floor(sx - r * 3); x <= Math.ceil(sx + r * 3); x++) {
        const d = Math.hypot(x + 0.5 - sx, y + 0.5 - sy) / r;
        img.add(x, y, mix(tint, [1, 1, 1], 0.5), b * Math.exp(-d * d));
      }
    }
  }
}

function drawRange(img, profile, color, { crest = null } = {}) {
  for (let x = 0; x < img.width; x++) {
    const top = profile(x + 0.5);
    for (let y = Math.max(0, Math.floor(top)); y < img.height; y++) {
      img.blend(x, y, color, clamp01(y + 1 - top));
      if (crest && y - top < 3) img.add(x, y, crest, 0.18 * clamp01(1 - (y - top) / 3));
    }
  }
}

// ---------- the two pictures ----------

/** 1200x630 link-preview card (the size Open Graph and X/Twitter expect). */
export function renderCard() {
  const img = new Image(1200, 630, BG_VOID);
  drawSky(img, { seed: 0x5eed, starCount: 260 });
  // A low moon-glow behind the range so the shard reads against light.
  const gx = 600, gy = 300, gr = 420;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const d = Math.hypot(x - gx, (y - gy) * 1.4) / gr;
      if (d < 1) img.add(x, y, mix(GOLD, COOL, 0.5), 0.09 * (1 - d) ** 2);
    }
  }
  const ranges = [
    { seed: 11, base: 470, amp: 190, peaks: 7, color: mix(SKY_LOW, BG_VOID, 0.25), crest: COOL },
    { seed: 23, base: 530, amp: 150, peaks: 9, color: mix(SKY_LOW, BG_VOID, 0.55), crest: GOLD },
    { seed: 37, base: 600, amp: 95, peaks: 12, color: mix(SKY_LOW, BG_VOID, 0.85), crest: null },
  ];
  for (const r of ranges) drawRange(img, ridgeProfile(img.width, r), r.color, { crest: r.crest });
  drawShard(img, 600 - 70, 130, 140, 172, { glow: 0.9 });
  return img;
}

/** Square app icon: the shard on the night background. */
export function renderIcon(size) {
  const img = new Image(size, size, BG_VOID);
  for (let y = 0; y < size; y++) {
    const c = mix(SKY_HIGH, SKY_LOW, (y / size) ** 1.4);
    for (let x = 0; x < size; x++) img.blend(x, y, c, 1);
  }
  // Keep the glyph inside the central 80% so maskable crops never clip it.
  const h = size * 0.62;
  const w = h * (52 / 80); // .mascotShard's box: 72-20 wide, 88-8 tall
  drawShard(img, (size - w) / 2, (size - h) / 2 - size * 0.01, w, h, { glow: 0.8 });
  return img;
}

export const OUTPUTS = {
  'og-card.png': () => renderCard(),
  'icon-180.png': () => renderIcon(180),
  'icon-512.png': () => renderIcon(512),
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = fileURLToPath(new URL('../src/ui/brand/', import.meta.url));
  await mkdir(outDir, { recursive: true });
  for (const [name, render] of Object.entries(OUTPUTS)) {
    const buf = render().png();
    await writeFile(path.join(outDir, name), buf);
    console.log(`${name}: ${buf.length} bytes`);
  }
}
