import { hexLerp, hexToRgb } from '../utils/color.js';
import { clamp01, lerp, smoothstep } from '../utils/math.js';

function rgb(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `${r},${g},${b}`;
}

function drawHorizonLight(ctx, width, height, celestial, color, alpha) {
  if (alpha < 0.005) return;
  const { anchor, isMoon } = celestial;
  const x = anchor.x;
  const y = lerp(anchor.y, height * 0.48, isMoon ? 0.36 : 0.64);
  const rx = width * (isMoon ? 0.33 : 0.52);
  const ry = height * (isMoon ? 0.24 : 0.36);
  const tint = rgb(hexLerp(isMoon ? '#83acd9' : '#ffae7d', color, 0.32));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, `rgba(${tint},${alpha})`);
  glow.addColorStop(0.42, `rgba(${tint},${alpha * 0.40})`);
  glow.addColorStop(1, `rgba(${tint},0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function drawCurtain(ctx, width, height, time, phase, lift, alpha, hue, detail) {
  const x = width * (0.04 + 0.20 * phase);
  const span = width * 0.72;
  const y = height * (0.36 + 0.035 * Math.sin(phase * 6));
  const rise = height * (0.078 + 0.105 * lift);
  const drift = time * 0.14 + phase * 6;
  const low = rgb(hexLerp('#5bedc2', hue, 0.24));
  const high = rgb(hexLerp('#8b83f1', hue, 0.32));
  const count = detail ? 48 : 24;
  const hem = (u) => y + height * (0.068 * Math.sin(u * 5.7 + drift)
    + 0.023 * Math.sin(u * 16 - drift * 0.62) - 0.078 * u);
  const fringe = (u) => rise * Math.sin(u * Math.PI) ** 0.55
    * (0.76 + 0.18 * Math.sin(u * 32 + drift) + 0.06 * Math.sin(u * 79 - drift));

  const color = ctx.createLinearGradient(x, y + height * 0.025, x + span * 0.33, y - rise);
  color.addColorStop(0, `rgba(${low},${alpha * 0.84})`);
  color.addColorStop(0.52, `rgba(${low},${alpha * 0.53})`);
  color.addColorStop(0.8, `rgba(${high},${alpha * 0.28})`);
  color.addColorStop(1, `rgba(${high},0)`);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, hem(0));
  for (let i = 1; i <= count; i++) {
    const u = i / count;
    ctx.lineTo(x + span * u, hem(u));
  }
  for (let i = count; i >= 0; i--) {
    const u = i / count;
    const h = fringe(u);
    ctx.lineTo(x + span * u + h * 0.46, hem(u) - h);
  }
  ctx.closePath();
  ctx.fill();

  const rim = ctx.createLinearGradient(x, 0, x + span, 0);
  rim.addColorStop(0, `rgba(${low},0)`);
  rim.addColorStop(0.27, `rgba(${low},${alpha * 0.67})`);
  rim.addColorStop(0.66, `rgba(${high},${alpha * 0.48})`);
  rim.addColorStop(1, `rgba(${high},0)`);
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(1, height * 0.004);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x, hem(0));
  for (let i = 1; i <= count; i++) {
    const u = i / count;
    ctx.lineTo(x + span * u, hem(u));
  }
  ctx.stroke();

  if (!detail) return;
  // Draw the vertical folds together so the curtain costs a constant number of canvas fills.
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, width * 0.0019);
  ctx.beginPath();
  for (let i = 1; i < count; i++) {
    const u = (i + Math.sin(i * 23.7) * 0.29) / count;
    const h = fringe(u) * (0.25 + 0.55 * Math.sin(i * 8.3) ** 2);
    const sx = x + span * u;
    const sy = hem(u);
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + h * 0.46, sy - h);
  }
  ctx.stroke();
}

/** Light in the Range's air, between the distant star field and local bodies. */
export function drawAlpineSkyLight(ctx, canvas, {
  celestial, color, night, opening, groove, upperEnergy, cloud, storm,
  auroraBias, phase, time, reducedFlash, detail,
}) {
  const { width, height } = canvas;
  const air = (1 - 0.55 * clamp01(cloud)) * (1 - 0.70 * clamp01(storm));
  const gain = clamp01(opening) * air;
  if (gain < 0.01 || width <= 0 || height <= 0) return;

  const phrase = clamp01(0.53 * groove + 0.47 * upperEnergy);
  const response = reducedFlash ? phrase * 0.20 : phrase;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const lowSun = 1 - smoothstep(0.14, 0.95, celestial.alt);
  const glowAlpha = celestial.isMoon ? celestial.alpha * 0.14
    : (0.10 + lowSun * 0.20) * smoothstep(0, 0.08, celestial.alt);
  drawHorizonLight(ctx, width, height, celestial, color, gain * glowAlpha * (0.8 + 0.2 * response));

  const dark = smoothstep(0.80, 1, night);
  const flare = smoothstep(0.08, 0.50, phrase);
  const curtainGain = gain * dark * (0.065 + 0.13 * clamp01(auroraBias) + 0.39 * (reducedFlash ? flare * 0.20 : flare));
  if (curtainGain >= 0.014) {
    const drift = reducedFlash ? 0 : time;
    const lift = clamp01(0.24 + 0.76 * response);
    if (detail) drawCurtain(ctx, width, height * 0.85, -drift * 0.65, 1 - phase, lift * 0.76, curtainGain * 0.50, color, false);
    drawCurtain(ctx, width, height, drift, phase, lift, curtainGain, color, detail);
  }
  ctx.restore();
}
