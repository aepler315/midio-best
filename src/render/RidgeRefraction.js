import { clamp01 } from '../utils/math.js';
import { hexToRgb } from '../utils/color.js';
import { miragePresence01, mirageShimmerPx } from '../world/FataMorgana.js';

const skylines = new WeakMap();

// Measure the rock itself so the refracted light uses the same crags, pan,
// and perspective as the mountain beneath it, including on a seeded replay.
function skyline(image) {
  if (skylines.has(image)) return skylines.get(image);
  const width = 384;
  const height = Math.max(1, Math.round(width * (image.naturalHeight ?? image.height) / (image.naturalWidth ?? image.width)));
  const sample = document.createElement('canvas');
  sample.width = width;
  sample.height = height;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const crest = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    let y = 0;
    while (y < height && pixels[(width * y + x) * 4 + 3] < 128) y++;
    crest[x] = y / height;
  }
  skylines.set(image, crest);
  return crest;
}

// A low, broken band of alpenglow follows the playing spectrum. The actual
// massif is painted over its base; only the few lifted pixels catch light.
export function drawRidgeRefraction(ctx, image, layout, bands, color, time, recipe, strength, still) {
  if (!image || strength < 0.01 || !bands?.length) return;
  const crest = skyline(image);
  const { mountainX: x, mountainY: y, mountainW: w, mountainH: h, screenWidth } = layout;
  const { r, g, b } = hexToRgb(color);
  const light = screenWidth > 0 ? ctx.createLinearGradient(0, 0, screenWidth, 0) : ctx.createLinearGradient(x, 0, x + w, 0);
  for (let i = 0; i < bands.length; i++) {
    const opacity = strength * 0.105 * clamp01(bands[i]) ** 1.5;
    light.addColorStop(i / Math.max(1, bands.length - 1), `rgba(${r},${g},${b},${opacity})`);
  }
  const mirage = still ? 0 : miragePresence01(time);
  ctx.save();
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  for (let i = 0; i < crest.length; i++) {
    const u = i / (crest.length - 1);
    const screenU = screenWidth > 0 ? clamp01((x + u * w) / screenWidth) : u;
    const band = screenU * (bands.length - 1);
    const low = Math.floor(band);
    const activity = bands[low] + (bands[Math.min(low + 1, bands.length - 1)] - bands[low]) * (band - low);
    const shimmer = mirage * mirageShimmerPx(recipe, screenU, time, 1.3);
    const lift = (still ? 0.003 : 0.008) * clamp01(activity) + shimmer * 0.001;
    ctx.lineTo(x + u * w, y + (crest[i] - lift) * h);
  }
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
