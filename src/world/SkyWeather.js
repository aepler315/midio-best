import { clamp, clamp01, lerp, smoothstep } from '../utils/math.js';
import { celestialXFracFor, celestialYFracFor } from './DayNight.js';

const WEATHERLESS_WORLDS = new Set(['airless', 'abyssal', 'nave']);

export function supportsSkyWeather(worldKind) {
  return !WEATHERLESS_WORLDS.has(worldKind);
}

/** The song bends the moon's path most while it is well above the horizon. */
export function moonOrbit(altitude, azimuth, weather, reducedMotion = false) {
  const xFrac = celestialXFracFor(azimuth);
  const yFrac = celestialYFracFor(altitude);
  if (!weather?.songprintActive) return { xFrac, yFrac };
  const motion = smoothstep(0, 0.7, altitude) * (reducedMotion ? 0.25 : 1);
  const verticalRoom = clamp01((yFrac - 0.12) / 0.16);
  return {
    xFrac: xFrac + 0.095 * motion * clamp(weather.moonX ?? 0, -1, 1),
    yFrac: yFrac - 0.045 * motion * verticalRoom * clamp(weather.moonY ?? 0, -1, 1),
  };
}

// Each bank has a flat, shadowed base and a few overlapping billows. Thin
// high clouds are visible first, then the same wind advects the lower front.
const BANKS = [
  [0.11, 0.17, 0.23, 0.048, 0.05],
  [0.49, 0.22, 0.32, 0.053, 0.12],
  [0.87, 0.12, 0.24, 0.047, 0.19],
  [0.28, 0.39, 0.29, 0.076, 0.27],
  [0.75, 0.34, 0.32, 0.079, 0.34],
  [0.06, 0.46, 0.28, 0.093, 0.44],
  [0.57, 0.42, 0.33, 0.105, 0.51],
];

function puff(ctx, x, y, width, height, rgb, opacity) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width, height);
  const shape = ctx.createRadialGradient(0, -0.2, 0, 0, 0, 1);
  shape.addColorStop(0, `rgba(${rgb},${opacity})`);
  shape.addColorStop(0.44, `rgba(${rgb},${opacity * 0.75})`);
  shape.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = shape;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/** Seasonal horizon wash and wind-driven clouds, drawn over the moon and stars. */
export function drawSongprintSky(ctx, canvas, weather, night, reducedMotion, particleMul = 1) {
  if (!weather?.songprintActive) return;
  const { width, height } = canvas;
  const cover = clamp01(weather.cloud01);
  const storm = clamp01(weather.storm01);
  const seasonStrength = clamp01(weather.seasonStrength01 ?? 1);
  const season = weather.seasonColorRgb || '177,214,238';
  const seasonAlpha = seasonStrength * (0.22 - 0.11 * night);
  const veil = ctx.createLinearGradient(0, 0, 0, height * 0.75);
  veil.addColorStop(0, `rgba(${season},0)`);
  veil.addColorStop(0.52, `rgba(${season},${seasonAlpha * 0.22})`);
  veil.addColorStop(1, `rgba(${season},${seasonAlpha})`);

  ctx.save();
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, width, height);
  if (storm > 0.02) {
    const darkening = ctx.createLinearGradient(0, 0, 0, height * 0.72);
    darkening.addColorStop(0, `rgba(12,19,40,${storm * 0.63})`);
    darkening.addColorStop(1, 'rgba(12,19,40,0)');
    ctx.fillStyle = darkening;
    ctx.fillRect(0, 0, width, height);
  }

  const highlight = [
    Math.round(lerp(lerp(219, 121, night), 113, storm)),
    Math.round(lerp(lerp(231, 143, night), 130, storm)),
    Math.round(lerp(lerp(244, 192, night), 169, storm)),
  ].join(',');
  const shadow = `${Math.round(lerp(66, 22, night))},${Math.round(lerp(80, 31, night))},${Math.round(lerp(108, 57, night))}`;
  const travel = (weather.windTravel || 0) * (reducedMotion ? 0.004 : 0.026);
  const period = 1.7;
  const bankCount = particleMul < 0.65 ? 4 : BANKS.length;
  for (let i = 0; i < bankCount; i++) {
    const [home, elevation, span, depth, threshold] = BANKS[i];
    const thickness = smoothstep(threshold, threshold + 0.4, cover + 0.15 * storm);
    if (thickness <= 0.01) continue;
    const x = ((((home + 0.35 + travel * (0.65 + elevation)) % period) + period) % period - 0.35) * width;
    const y = elevation * height;
    const w = span * width;
    const h = depth * height * (1 + 0.5 * storm);
    const alpha = thickness * (0.38 + 0.39 * storm);
    puff(ctx, x, y + h * 0.17, w, h * 0.65, shadow, alpha * 0.95);
    puff(ctx, x - w * 0.28, y - h * 0.10, w * 0.55, h * 0.74, highlight, alpha * 0.65);
    puff(ctx, x + w * 0.13, y - h * 0.24, w * 0.60, h * 0.95, highlight, alpha);
    puff(ctx, x + w * 0.43, y + h * 0.05, w * 0.52, h * 0.56, highlight, alpha * 0.65);
  }
  ctx.restore();
}
