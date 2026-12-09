// A southeast-facing Teton skyline on continuously scrolling photo plates.
import { clamp, clamp01, lerp, mulberry32, smoothstep } from '../utils/math.js';
import { drawRidgeRefraction } from './RidgeRefraction.js';
import { tetonSoutheastCrest } from './terrain/TetonSkyline.js';

const MASSIF = 'teton-massif.webp';
const MIDRANGE = 'teton-midrange.webp';
const WOODLAND = 'lodgepole-foothills.webp';
const GROUND = 'teton-ground.webp';
const VARIANTS = [0, -1, -0.55, 0.55, 1];
const PLATE_FILES = [MASSIF, MIDRANGE, WOODLAND, GROUND];
const plates = new Map();
const panoramas = new WeakMap();
const moonlit = new WeakMap();
const warmQueue = [];
let warming = false;

function warmNextPanorama() {
  if (warming || !warmQueue.length) return;
  warming = true;
  requestIdleCallback(() => {
    // Give every decoded depth its opening-frame variant first.
    warmQueue.sort((a, b) => a.variant - b.variant);
    const { image, filename, variant } = warmQueue.shift();
    panoramaVariant(image, filename, variant);
    warming = false;
    warmNextPanorama();
  });
}

function queuePanoramas(image, filename) {
  for (let variant = 0; variant < VARIANTS.length; variant++) {
    warmQueue.push({ image, filename, variant });
  }
  warmNextPanorama();
}

export function preloadTetonRange() {
  if (typeof Image === 'undefined') return;
  for (const filename of PLATE_FILES) {
    if (plates.has(filename)) continue;
    const image = new Image();
    image.decoding = 'async';
    image.src = new URL('./terrain/' + filename, import.meta.url).href;
    plates.set(filename, image);
    if (filename !== GROUND && typeof requestIdleCallback === 'function' && typeof image.decode === 'function') {
      image.decode().then(() => queuePanoramas(image, filename), () => {});
    }
  }
}

function readyPlate(filename) {
  const image = plates.get(filename);
  return image?.complete && image.naturalWidth ? image : null;
}

function visibleTiles(viewWidth, pitch, y, height, scroll, terrain, depth) {
  const phase = clamp01(terrain.phase ?? 0.5) * Math.PI * 2 + depth;
  const cadence = clamp01(terrain.cadence ?? 0.5);
  const relief = clamp01(terrain.relief ?? 0.5);
  const variance = (0.045 + 0.105 * relief) * pitch;
  const wavelength = 0.68 + 0.64 * cadence + depth * 0.08;
  const startOf = (index) => index * pitch
    + (Math.sin(index * wavelength + phase) - Math.sin(phase)) * variance;
  const tiles = [];
  let index = Math.floor(scroll / pitch) - 1;
  let left = startOf(index) - scroll;
  for (; left < viewWidth; index++) {
    const right = startOf(index + 1) - scroll;
    if (right > 0) {
      const width = right - left;
      const rng = mulberry32((terrain.seed ?? 0) ^ Math.imul(index, 0x51ed270b) ^ Math.imul(depth, 0x85ebca6b));
      const variant = index === 0 ? 0 : Math.floor(rng() * VARIANTS.length);
      tiles.push({ index, x: left, y, width, height, variant });
    }
    left = right;
  }
  return { scroll, tiles };
}

export function tetonLayout({ width, height }, groundY, worldX, swell = 0, profile = null) {
  const terrain = profile ?? {};
  const phase = clamp01(terrain.phase ?? 0.5) - 0.5;
  const silhouette = clamp(terrain.silhouette ?? 0, -1, 1);
  const relief = clamp01(terrain.relief ?? 0.5);
  const distance = Number.isSafeInteger(Math.trunc(worldX)) ? worldX : (worldX % (2 ** 40) || 0);
  const lakeY = groundY - height * 0.224;
  const mountainW = Math.max(1, width * 1.18, height * 2.06) * (1 + 0.13 * silhouette);
  const mountainH = mountainW / 3;
  const mountainY = height * 0.37 - mountainH * 0.054 - clamp01(swell) * height * 0.003;
  const midW = Math.max(1, width * 1.24, height * 2.05) * (0.95 + 0.1 * relief);
  const midH = midW / 3;
  const midY = lakeY - midH * 0.65;
  const treeW = Math.max(1, width * 1.42, height * 2.48);
  const treeH = treeW / 3;
  const treeY = groundY - height * 0.26 - treeH * 0.5;
  // Start with the Grand near the middle, then keep passing new tiles.
  const mountainScroll = distance * 0.055 + mountainW * (0.385 + 0.11 * phase) - width * 0.49;
  const midScroll = distance * 0.09 + midW * (0.50 + 0.22 * phase) - width * 0.50;
  const treeScroll = distance * 0.14 + treeW * 0.34 * phase;
  return {
    width, lakeY, mountainH, mountainScroll,
    massif: visibleTiles(width, mountainW, mountainY, mountainH, mountainScroll, terrain, 1),
    midrange: visibleTiles(width, midW, midY, midH, midScroll, terrain, 2),
    woodland: visibleTiles(width, treeW, treeY, treeH, treeScroll, terrain, 3),
  };
}

function surface(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function blendPixel(input, left, right, output, at, t) {
  const a = input[left + 3] * (1 - t);
  const b = input[right + 3] * t;
  const alpha = a + b;
  output[at + 3] = alpha;
  if (alpha <= 0) return;
  for (let channel = 0; channel < 3; channel++) {
    output[at + channel] = (input[left + channel] * a + input[right + channel] * b) / alpha;
  }
}

function preparePanorama(image, filename) {
  const width = Math.min(filename === MIDRANGE ? 1280 : 1536, image.naturalWidth);
  const height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
  const ctx = surface(width, height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  const source = ctx.getImageData(0, 0, width, height).data;
  const base = source.slice();
  const feather = Math.floor(width * 0.08);
  // Both edges converge on identical premultiplied pixels. The tapered
  // shoulder mixes in the opposite edge without flipping the central peaks.
  for (let x = 0; x < feather; x++) {
    const weight = 0.5 * (1 - smoothstep(0, feather, x));
    for (let y = 0; y < height; y++) {
      const left = 4 * (y * width + x);
      const right = 4 * (y * width + width - 1 - x);
      blendPixel(source, left, right, base, left, weight);
      blendPixel(source, right, left, base, right, weight);
    }
  }

  const crest = new Uint16Array(width);
  for (let x = 0; x < width; x++) {
    let y = 0;
    while (y < height - 1 && base[4 * (y * width + x) + 3] < 128) y++;
    crest[x] = y;
  }
  return { width, height, base, crest, variants: [] };
}

function panoramaVariant(image, filename, variant) {
  if (!panoramas.has(image)) panoramas.set(image, preparePanorama(image, filename));
  const panorama = panoramas.get(image);
  if (panorama.variants[variant]) return panorama.variants[variant];

  const { width, height, base, crest } = panorama;
  const canvas = surface(width, height);
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(width, height);
  pixels.data.set(base);
  const lastRow = height - 1;
  const lift = VARIANTS[variant];
  for (let x = 0; x < width; x++) {
    const u = x / Math.max(1, width - 1);
    const from = crest[x];
    const edge = smoothstep(0.08, 0.26, u) * (1 - smoothstep(0.74, 0.92, u));
    const target = filename === MASSIF ? tetonSoutheastCrest(u) : null;
    // Let the measured skyline guide the photo without pinching its broad granite faces.
    const geographic = target == null ? from : lerp(from, target * lastRow, 0.32 * edge);
    const preserveSummits = filename === MASSIF ? 1 - 0.84 * smoothstep(0.13, 0.25, u) * (1 - smoothstep(0.62, 0.72, u)) : 1;
    const variation = lift * lastRow * edge * preserveSummits * (0.052 + 0.038 * Math.cos(u * 10));
    const to = clamp(geographic + variation, 1, lastRow - 1);
    if (Math.abs(from - to) < 0.001) continue;
    for (let y = 0; y < height; y++) {
      const sample = y < to
        ? y * from / to
        : from + (y - to) * (lastRow - from) / (lastRow - to);
      const row = Math.floor(sample);
      const a = 4 * (row * width + x);
      const b = 4 * (Math.min(lastRow, row + 1) * width + x);
      const out = 4 * (y * width + x);
      blendPixel(base, a, b, pixels.data, out, sample - row);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  panorama.variants[variant] = canvas;
  return canvas;
}

function moonlitPlate(image) {
  if (!moonlit.has(image)) {
    const shade = surface(image.naturalWidth ?? image.width, image.naturalHeight ?? image.height);
    const paint = shade.getContext('2d');
    paint.drawImage(image, 0, 0);
    paint.globalCompositeOperation = 'source-atop';
    paint.fillStyle = 'rgba(8,23,43,0.70)';
    paint.fillRect(0, 0, shade.width, shade.height);
    moonlit.set(image, shade);
  }
  return moonlit.get(image);
}

function drawTiles(ctx, filename, tiles, shade, reflection = false) {
  const source = readyPlate(filename);
  if (!source) return;
  for (const { variant, x, y, width, height } of tiles) {
    const photo = panoramaVariant(source, filename, variant);
    // A subpixel overdraw closes raster gaps between adjacent quads. Their
    // source edges match, so the overdraw follows the same skyline.
    ctx.drawImage(reflection ? moonlitPlate(photo) : photo, x, y, width + 0.5, height);
    if (!reflection && shade > 0.012) {
      ctx.save();
      ctx.globalAlpha *= shade;
      ctx.drawImage(moonlitPlate(photo), x, y, width + 0.5, height);
      ctx.restore();
    }
  }
}

export function drawTetonMassif(ctx, layout, night) {
  drawTiles(ctx, MASSIF, layout.massif.tiles, 0.25 + 0.72 * clamp01(night));
}

export function drawTetonMidrange(ctx, layout, night) {
  drawTiles(ctx, MIDRANGE, layout.midrange.tiles, 0.12 + 0.52 * clamp01(night));
}

export function drawLodgepoleSpur(ctx, layout, night = 0) {
  drawTiles(ctx, WOODLAND, layout.woodland.tiles, 0.58 * clamp01(night));
}

export function drawTetonRefraction(ctx, layout, bands, color, time, recipe, strength, still, softHalo = true) {
  const source = readyPlate(MASSIF);
  if (!source || strength < 0.01) return;
  for (const { x, y, width, height, variant } of layout.massif.tiles) {
    const tile = panoramaVariant(source, MASSIF, variant);
    drawRidgeRefraction(ctx, tile, {
      mountainX: x, mountainY: y, mountainW: width, mountainH: height, screenWidth: layout.width,
    }, bands, color, time, recipe, strength, still, softHalo);
  }
}

export function clipAlpineLake(ctx, canvas, layout) {
  const { width, height } = canvas;
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width + 12; x += 12) {
    const u = (x + layout.mountainScroll) / Math.max(1, width);
    const bank = 0.014 + 0.009 * Math.sin(u * 17.3) + 0.004 * Math.sin(u * 43.7 + 2.1) + 0.002 * Math.sin(u * 97);
    ctx.lineTo(x, layout.lakeY + height * bank);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.clip();
}

function drawRippledMassif(ctx, layout, plane, time, swell) {
  const source = readyPlate(MASSIF);
  if (!source) return;
  const rowCount = 8;
  const near = 0.01 * layout.mountainH;
  const depth = 0.29 * layout.mountainH;
  for (const { variant, x, y, width, height } of layout.massif.tiles) {
    const photo = moonlitPlate(panoramaVariant(source, MASSIF, variant));
    for (let row = 0; row < rowCount; row++) {
      const u = row / rowCount;
      // Reflected rows get wider and move farther as they approach the camera.
      // Every tile shares these offsets so the panorama stays joined.
      const lineY = plane + near + depth * u ** 1.55;
      const nextY = plane + near + depth * ((row + 1) / rowCount) ** 1.55;
      const top = clamp(plane - (nextY - plane) / 0.36, y, y + height);
      const bottom = clamp(plane - (lineY - plane) / 0.36, y, y + height);
      if (bottom <= top) continue;
      const shift = (1 + 7 * swell) * (0.18 + 0.82 * u) * Math.sin(u * 19 - time * 1.6);
      ctx.drawImage(photo, 0, (top - y) * photo.height / height, photo.width, (bottom - top) * photo.height / height,
        x + shift, top, width + 0.5, bottom - top);
    }
  }
}

export function drawLakeReflection(ctx, layout, night, {
  xFrac, color, visibility = 0, energy = 0, time = 0, reducedFlash = false, ripples = false,
} = {}) {
  // The lake reflects the same tiles, geometry and travel as the skyline.
  const plane = layout.lakeY + layout.mountainH * 0.012;
  ctx.save();
  ctx.translate(0, plane * 1.36);
  ctx.scale(1, -0.36);
  ctx.globalAlpha *= 0.34 + 0.12 * clamp01(night);
  if (ripples && !reducedFlash) {
    drawRippledMassif(ctx, layout, plane, time, clamp01(energy));
  } else {
    drawTiles(ctx, MASSIF, layout.massif.tiles, 0, true);
  }
  ctx.restore();

  if (!Number.isFinite(xFrac) || !color || visibility <= 0.02) return;
  const x = clamp01(xFrac) * layout.width;
  const spread = Math.min(124, layout.width * (0.07 + 0.025 * clamp01(energy)));
  const timePhase = reducedFlash ? 0 : time * 0.85;
  const gain = clamp01(visibility) * (0.17 + (reducedFlash ? 0.065 : 0.37) * clamp01(energy));
  const reflection = ctx.createLinearGradient(x - spread, 0, x + spread, 0);
  reflection.addColorStop(0, `${color}00`);
  reflection.addColorStop(0.32, `${color}91`);
  reflection.addColorStop(0.5, color);
  reflection.addColorStop(0.68, `${color}91`);
  reflection.addColorStop(1, `${color}00`);

  // Broken wave crests scatter the same light as the sky. The slow bass
  // envelope widens their luster; the underlying skyline stays continuous.
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = reflection;
  ctx.lineCap = 'round';
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < 9; i++) {
    const u = (i + 0.5) / 9;
    const y = layout.lakeY + layout.mountainH * (0.034 + 0.19 * u ** 1.52);
    const phase = i * 2.37;
    const drift = Math.sin(phase + timePhase);
    const center = x + spread * (0.08 + 0.25 * u) * drift;
    const reach = spread * (0.20 + 0.73 * u) * (0.78 + 0.22 * Math.sin(phase - timePhase));
    const separation = reach * (0.18 + 0.15 * Math.sin(phase + 1));
    ctx.globalAlpha = alpha * gain * (1 - 0.74 * u) * (0.76 + 0.24 * Math.cos(phase - timePhase));
    ctx.lineWidth = 0.9 + 1.15 * u;
    ctx.beginPath();
    ctx.moveTo(center - reach, y);
    ctx.lineTo(center - separation, y + 0.4);
    ctx.moveTo(center + separation * 0.65, y + 0.65);
    ctx.lineTo(center + reach * 0.75, y + 0.3);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawTetonGround(ctx, canvas, scroll, top, night, path = null) {
  const ground = readyPlate(GROUND);
  if (!ground || top >= canvas.height) return false;
  const height = Math.max(canvas.height - top, canvas.height * 0.25);
  const width = height * ground.naturalWidth / ground.naturalHeight;
  const shade = 0.42 * clamp01(night);
  const first = Math.floor(scroll / width);
  ctx.save();
  if (path) ctx.clip(path);
  for (let i = first; i * width - scroll < canvas.width; i++) {
    const x = i * width - scroll;
    const mirrored = Math.abs(i % 2) === 1;
    ctx.save();
    ctx.translate(mirrored ? x + width : x, top);
    if (mirrored) ctx.scale(-1, 1);
    ctx.drawImage(ground, 0, 0, width + 0.5, height);
    if (shade > 0.012) {
      ctx.globalAlpha *= shade;
      ctx.drawImage(moonlitPlate(ground), 0, 0, width + 0.5, height);
    }
    ctx.restore();
  }
  ctx.restore();
  return true;
}
