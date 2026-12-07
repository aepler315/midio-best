import { clamp01, lerp, smoothstep } from '../utils/math.js';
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

function activityAt(bands, screenU) {
  const index = screenU * (bands.length - 1);
  const base = Math.floor(index);
  return clamp01(lerp(bands[base], bands[Math.min(base + 1, bands.length - 1)], index - base));
}

// Light sweeps across exposed summits. The photo covers the lower half of
// each stroke, leaving a thin bright edge and a short falloff into the air.
export function drawRidgeRefraction(ctx, image, layout, bands, color, time, recipe, strength, still, softHalo = true) {
  if (!image || strength < 0.01 || !bands?.length) return;
  const crest = skyline(image);
  const { mountainX: x, mountainY: y, mountainW: w, mountainH: h, screenWidth } = layout;
  const { r, g, b } = hexToRgb(color);
  const pale = still ? 0.24 : 0.34;
  const litRgb = `${Math.round(lerp(r, 255, pale))},${Math.round(lerp(g, 249, pale))},${Math.round(lerp(b, 247, pale))}`;
  const screenAt = (u) => screenWidth > 0 ? clamp01((x + u * w) / screenWidth) : u;
  const light = ctx.createLinearGradient(x, 0, x + w, 0);
  const phase = (recipe?.shimmerPhase ?? 0) + (still ? 0 : time * 0.58);
  for (let i = 0; i <= 28; i++) {
    const u = i / 28;
    const screenU = screenAt(u);
    const elevation = crest[Math.round(u * (crest.length - 1))];
    const activity = activityAt(bands, screenU);
    const summit = 1 - smoothstep(0.22, 0.51, elevation);
    const sweep = smoothstep(0.04, 0.88, 0.5 + 0.5 * Math.sin(screenU * 16 - phase));
    const opacity = Math.min(still ? 0.21 : 0.57,
      strength * Math.sqrt(activity) * (0.028 + 0.72 * summit * (0.18 + 0.82 * sweep)));
    light.addColorStop(u, `rgba(${litRgb},${opacity})`);
  }
  const mirage = still || !recipe ? 0 : miragePresence01(time);
  ctx.save();
  ctx.strokeStyle = light;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < crest.length; i++) {
    const u = i / (crest.length - 1);
    const screenU = screenAt(u);
    const activity = activityAt(bands, screenU);
    const shimmer = mirage ? mirage * mirageShimmerPx(recipe, screenU, time, 0.8) : 0;
    const lift = 0.9 + (still ? 0.6 : 2.2) * activity + shimmer;
    const crestY = y + crest[i] * h - lift;
    if (i === 0) ctx.moveTo(x, crestY);
    else ctx.lineTo(x + u * w, crestY);
  }
  const alpha = ctx.globalAlpha;
  if (softHalo && !still) {
    ctx.globalAlpha = alpha * 0.14;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.29;
    ctx.lineWidth = 4.5;
    ctx.stroke();
  }
  ctx.globalAlpha = alpha;
  ctx.lineWidth = still ? 1.35 : 1.9;
  ctx.stroke();
  ctx.restore();
}
