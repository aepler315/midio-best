import { clamp01, lerp } from '../utils/math.js';
import { hexLerp, hexToRgb, rgbToHsl } from '../utils/color.js';
import { capFlashAlpha, flashCompositeOp } from '../ui/Accessibility.js';
import {
  mirageHeight01, mirageShimmerPx, miragePresence01, MIRAGE_PARALLAX, MIRAGE_TILE_PX,
} from './FataMorgana.js';
import { OCEAN_HORIZON_FRAC } from './Ocean.js';

// Midio-5 #241 (513817d9). Use one causal sample of the last 1.2s of
// actual audio. A sustained groove deforms the contours, but a dense wall
// of sound settles them. An energetic phrase entrance lifts the whole stack.
export function ridgeEnvelope(nowMs, curves, rhythm, section, previous, source, reduced) {
  let bass = 0, energy = 0;
  for (let i = 0; i < 60; i++) {
    const at = nowMs - (i + 0.5) * 20;
    if (at < 0) break;
    bass += (clamp01(curves?.sample?.(0, at)) + clamp01(curves?.sample?.(1, at))) / 120;
    energy += clamp01(curves?.globalEnergyNorm?.(at)) / 60;
  }
  const age = nowMs - (rhythm?.tMs ?? -Infinity);
  const accent = age >= 0 && age < 800 ? clamp01(rhythm.vel) * Math.exp(-age / 150) : 0;
  const floor = lerp(0.08, 0.55, energy);
  const step = (section?.meanEnergy ?? 0) - (previous?.meanEnergy ?? 0);
  const lift = clamp01((step - 0.05) / 0.17) * lerp(0.45, 1, clamp01(section?.relEnergy01 ?? 0.5));
  const elapsed = nowMs - (section?.startMs ?? 0);
  const span = Math.min(4000, (section?.endMs ?? 0) - (section?.startMs ?? 0));
  const trust = source === 'ssm' ? 1 : source === 'energy-novelty' ? 0.5 : 0;
  const reveal = previous && elapsed > 0 && elapsed < span
    ? Math.sin(Math.PI * elapsed / span) ** 2 * trust : 0;
  const groove = energy < 0.4 ? lerp(0.16, 0.82, energy / 0.4)
    : lerp(0.82, 0.28, (energy - 0.4) / 0.6);
  const motion = reduced ? 0.25 : 1;
  return {
    groove: groove * (reduced ? 0.5 : 1),
    sustain: lerp(0.10, 0.78, bass) * motion,
    scaleMul: 1 + (reduced ? 0.05 : 0.18) * reveal * lift,
    kickMul: lerp(1, 0.18, energy) * motion,
    gesture: clamp01((accent - floor) / (1 - floor)) * motion,
  };
}

// Project the disc through the same sky and ground matrices as the actual
// drawing. Shake, roll, overscan and pullbacks all affect the inverse.
export function projectCelestial(frame, radius, sky, ground) {
  const { anchor, alpha, isMoon } = frame;
  if (alpha <= 0.02) return null;
  const { x, y } = anchor;
  if (!sky || !ground) return { x, y, radius, alpha, isMoon };
  const det = ground.a * ground.d - ground.b * ground.c;
  if (!det) return null;
  const dx = sky.a * x + sky.c * y + sky.e - ground.e;
  const dy = sky.b * x + sky.d * y + sky.f - ground.f;
  const scale = Math.sqrt(Math.abs((sky.a * sky.d - sky.b * sky.c) / det));
  return {
    x: (ground.d * dx - ground.c * dy) / det,
    y: (ground.a * dy - ground.b * dx) / det,
    radius: radius * scale, alpha, isMoon,
  };
}

// The #65 silhouette and #84's 2ff6a4b5 correction. The old ocean and ground
// mirages shared a method name, so the ground effect silently won. Trace one
// path, then compress that same image into the lower refracted echo.
export function drawFataMorgana(ctx, { width, height }, worldX, recipe, time, air, reduced, detail) {
  const horizon = height * OCEAN_HORIZON_FRAC;
  const sink = Math.max(14, height * 0.015);
  const peak = Math.max(60, height * 0.13);
  const shimmer = reduced ? 0 : Math.max(1.5, height * 0.006);
  const step = detail ? 6 : 12;
  const path = new Path2D();
  path.moveTo(-step, 0);
  for (let x = -step; x <= width + step; x += step) {
    const u = (x + worldX * MIRAGE_PARALLAX) / MIRAGE_TILE_PX;
    path.lineTo(x, -peak * mirageHeight01(recipe, u) + mirageShimmerPx(recipe, u, time, shimmer));
  }
  path.lineTo(width + step, 0);
  path.closePath();
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, horizon + sink * 0.6);
  ctx.clip();
  ctx.translate(0, horizon + sink);
  ctx.fillStyle = hexLerp('#eef4fb', air, 0.35);
  ctx.globalAlpha *= 0.10 + 0.10 * miragePresence01(time);
  ctx.fill(path);
  ctx.translate(0, 0.5 * sink);
  ctx.scale(1, 0.34);
  ctx.globalAlpha *= 0.45;
  ctx.fill(path);
  ctx.restore();
}

// Restrict the darkest inks to the violet/blue sector so the full hue
// rotation of a new key never sends the whole picture through olive or grey.
// Separate phases let the sky, luminous strings and rock answer each other.
function phaseOf(hex) {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHsl(r, g, b).h * Math.PI / 180;
}

export function skyInk(original, fraction, halo, night) {
  const phase = phaseOf(halo);
  const { r, g, b } = hexToRgb(original);
  const level = rgbToHsl(r, g, b).l;
  const value = 8 + fraction * (49 - 22 * night) + level * (6 + fraction * 12);
  const hue = 239 + fraction * 56 + (22 + fraction * 26) * Math.sin(phase - fraction * 0.75);
  return hsl(hue, 66, value);
}

export function groundInk(tint) {
  return hexLerp('#122768', '#4a186c', (1 + Math.sin(phaseOf(tint))) * 0.5);
}

// The near grid travels with the runners' feet. The enclosing clip is the
// exact surface used for contact, so no line can rise above the track.
export function drawRunway(ctx, width, height, crest, worldX, ink) {
  const depth = height - crest;
  const grad = ctx.createLinearGradient(0, crest, 0, height);
  grad.addColorStop(0, ink);
  grad.addColorStop(0.47, '#181648');
  grad.addColorStop(1, '#090822');
  ctx.fillStyle = grad;
  ctx.fillRect(0, crest, width, depth);
  const step = 105;
  ctx.beginPath();
  for (let x = -(worldX % step) - step; x < width + step; x += step) {
    ctx.moveTo(x, crest);
    ctx.lineTo(x + (x - width / 2) * 0.71, height);
  }
  for (const d of [0.16, 0.33, 0.58, 0.94]) {
    ctx.moveTo(0, crest + d * depth);
    ctx.lineTo(width, crest + d * depth);
  }
  ctx.strokeStyle = '#a7b8ff30';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function hsl(hue, saturation, lightness, alpha = 1) {
  return `hsla(${hue.toFixed(2)},${saturation}%,${lightness.toFixed(2)}%,${alpha})`;
}

// #62's cosine-interpolated, seven-band dancing horizon. Even a rest has
// a moving contour. In loud sections the highlight stays narrow and tinted.
export function drawHorizonEQ(ctx, { width, height }, scroll, time, bands, color, gain, reduced, detail, phrase = 0) {
  const baseline = height * 0.53;
  const range = height * 0.31;
  const samples = detail ? 96 : 56;
  const phase = scroll * 0.0018;
  const path = new Path2D();
  const speed = reduced ? 0.38 : 1.6;
  for (let i = -1; i <= samples + 1; i++) {
    const u = i / samples;
    const p = ((u * bands.length + phase) % bands.length + bands.length) % bands.length;
    const k = Math.floor(p);
    const f = (1 - Math.cos((p - k) * Math.PI)) / 2;
    const v = clamp01(lerp(bands[k], bands[(k + 1) % bands.length], f));
    const wave = Math.sin(u * Math.PI * 7 + time * speed) * height * 0.017 * (0.55 + v);
    const y = baseline - range * (reduced ? 0.24 + v * 0.44 : 0.11 + v * 0.89) - wave;
    if (i === -1) path.moveTo(u * width, y);
    else path.lineTo(u * width, y);
  }
  const body = new Path2D(path);
  body.lineTo(width + width / samples, height * 0.69);
  body.lineTo(-width / samples, height * 0.69);
  body.closePath();

  // A travelling spectrum in the body, led by a narrow incandescent edge.
  // Reproject the same path at successively lower tensions for the echoes.
  // Rotate through ice, violet and rose over successive phrases. A
  // repeated key keeps its harmonic bias even as the arrangement grows.
  const angle = phaseOf(color) + phrase * 1.32 + 0.26 * Math.sin(time * 0.23);
  const hue = 278 + (reduced ? 43 : 82) * Math.sin(angle);
  const wash = ctx.createLinearGradient(0, baseline - range, 0, height * 0.69);
  wash.addColorStop(0, hsl(hue, 95, 62, 0.83));
  wash.addColorStop(0.55, hsl(hue - 33, 97, 58, 0.61));
  wash.addColorStop(1, hsl(hue - 62, 99, 41, 0));
  const spectral = (lightness) => {
    const paint = ctx.createLinearGradient(0, 0, width, 0);
    paint.addColorStop(0, hsl(hue - 54, 97, lightness));
    paint.addColorStop(0.5, hsl(hue + 12, 95, lightness));
    paint.addColorStop(1, hsl(hue + 47, 100, lightness));
    return paint;
  };
  ctx.save();
  const alpha = ctx.globalAlpha * clamp01(gain);
  ctx.globalCompositeOperation = flashCompositeOp(reduced);
  ctx.fillStyle = wash;
  ctx.globalAlpha = capFlashAlpha(alpha * 0.93, reduced);
  ctx.fill(body);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = spectral(61);
  if (detail) {
    ctx.globalAlpha = capFlashAlpha(alpha * 0.09, reduced);
    ctx.lineWidth = 23;
    ctx.stroke(path);
  }
  ctx.globalAlpha = capFlashAlpha(alpha * 0.21, reduced);
  ctx.lineWidth = 9;
  ctx.stroke(path);
  ctx.globalAlpha = capFlashAlpha(alpha * 0.43, reduced);
  ctx.lineWidth = 4;
  ctx.stroke(path);
  ctx.strokeStyle = spectral(83);
  ctx.globalAlpha = capFlashAlpha(alpha, reduced);
  ctx.lineWidth = 2;
  ctx.stroke(path);
  const count = detail ? 9 : 5;
  ctx.lineWidth = detail ? 1.05 : 1.45;
  for (let i = 1; i <= count; i++) {
    const d = i / count;
    ctx.save();
    ctx.translate(0, height * 0.185 * d);
    ctx.scale(1, 1 - 0.14 * d);
    ctx.globalAlpha = capFlashAlpha(alpha * 0.55 * (1 - d * 0.92), reduced);
    ctx.stroke(path);
    ctx.restore();
  }
  ctx.restore();
}

// Far buttes, asymmetric horns, faceted crags, rolling near hills. Each
// layer uses the SAME deformed path for its fill and its luminous outline.
const layers = {
  L2: { hue: 268, light: 38, stroke: 0.73 },
  L3: { hue: 244, light: 24, stroke: 0.78 },
  L4: { hue: 230, light: 15, stroke: 0.68 },
  L5: { hue: 218, light: 9, stroke: 0.57 },
};
export function drawGeometricLayer(ctx, geom, key, tint, halo, response, detail) {
  const { pts, bottomY, bakedCrestY, crestY } = geom;
  const { hue, light, stroke } = layers[key];
  const ink = hue + Math.sin(phaseOf(tint)) * 19;
  const edge = hue + 20 * Math.sin(phaseOf(halo)) + (key === 'L2' ? 29 : -6);
  const rim = hsl(edge, 96, 80);
  const crest = new Path2D();
  crest.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) crest.lineTo(pts[i].x, pts[i].y);
  const body = new Path2D(crest);
  body.lineTo(pts[pts.length - 1].x, bottomY);
  body.lineTo(pts[0].x, bottomY);
  body.closePath();
  const grad = ctx.createLinearGradient(0, Math.min(crestY, bakedCrestY), 0, bottomY);
  grad.addColorStop(0, hsl(ink, 62, light * (1 + response * 0.18)));
  grad.addColorStop(0.5, hsl(ink - 10, 56, light * 0.64));
  grad.addColorStop(1, '#080826');
  ctx.save();
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = grad;
  ctx.fill(body);
  if (detail && (key === 'L2' || key === 'L3')) {
    ctx.save();
    ctx.clip(body);
    ctx.beginPath();
    const step = key === 'L2' ? 36 : 26;
    for (let y = bottomY; y >= crestY - step; y -= step) {
      const slope = key === 'L2' ? 13 : -19;
      ctx.moveTo(pts[0].x, y);
      ctx.lineTo(pts[pts.length - 1].x, y + slope);
    }
    ctx.strokeStyle = '#080721';
    ctx.lineWidth = step * 0.19;
    ctx.globalAlpha = alpha * 0.12;
    ctx.stroke();
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = rim;
  if (detail) {
    ctx.lineWidth = 6;
    ctx.globalAlpha = alpha * 0.09;
    ctx.stroke(crest);
  }
  ctx.lineWidth = key === 'L5' ? 1.2 : 1.45;
  ctx.globalAlpha = alpha * (stroke + response * 0.16);
  ctx.stroke(crest);
  ctx.restore();
}
