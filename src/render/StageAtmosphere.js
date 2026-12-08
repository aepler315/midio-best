import { beamTrianglePoints } from '../world/LightRig.js';
import { flashCompositeOp } from '../ui/Accessibility.js';
import { clamp01, lerpHue, mulberry32, smoothstep } from '../utils/math.js';

// Give each accent time to go dark between kicks, even in double-bass runs.
const KICK_GAP_MS = 420;
const ATTACK_MS = 32;
const RELEASE_MS = 238;
const BEAMS = [
  { x: 0.16, angle: 0.51, hue: 196 },
  { x: 0.86, angle: -0.53, hue: 311 },
];
const MIST_LAYERS = [
  { x: 0.59, y: 0.016, width: 0.55, height: 0.073, hue: 202, opacity: 0.24 },
  { x: 0.18, y: -0.043, width: 0.29, height: 0.037, hue: 216, opacity: 0.21 },
  { x: 0.86, y: 0.05, width: 0.34, height: 0.052, hue: 294, opacity: 0.18 },
];

function color(hue, lightness, alpha) {
  return `hsl(${hue} 92% ${lightness}% / ${alpha})`;
}

function fillBeam(ctx, x, y, theta, halfAngle, length) {
  const { left, right } = beamTrianglePoints(x, y, theta, halfAngle, length);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.closePath();
  ctx.fill();
}

export class StageAtmosphere {
  constructor(seed) {
    this.phase = mulberry32(seed ^ 0x39cf1)() * 2 * Math.PI;
    this.reset();
  }

  reset() {
    this.kickAtMs = -Infinity;
    this.kickVelocity = 0;
    this.pulseBank = 1;
  }

  onKick(timeMs, velocity) {
    if (timeMs - this.kickAtMs < KICK_GAP_MS) return;
    this.kickAtMs = timeMs;
    this.kickVelocity = clamp01(velocity);
    this.pulseBank = 1 - this.pulseBank;
  }

  pulseAt(timeMs, reducedFlash = false) {
    const age = timeMs - this.kickAtMs;
    if (reducedFlash || age < 0 || age >= ATTACK_MS + RELEASE_MS) return 0;
    const strength = age < ATTACK_MS
      ? smoothstep(0, ATTACK_MS, age)
      : 1 - smoothstep(ATTACK_MS, ATTACK_MS + RELEASE_MS, age);
    return this.kickVelocity * strength;
  }

  // The terrain plates paint over these searchlights and mask their bases.
  drawBeams(ctx, { width, height }, lakeY, { timeMs, hue, gain, reducedFlash, fullEffects }) {
    if (gain <= 0.01) return;
    const pulse = this.pulseAt(timeMs, reducedFlash);
    const sweep = reducedFlash ? 0 : Math.sin(timeMs / 1900 + this.phase);
    const y = lakeY - 0.012 * height;
    const length = height * 0.85;
    ctx.save();
    ctx.globalCompositeOperation = flashCompositeOp(reducedFlash);
    for (let i = 0; i < BEAMS.length; i++) {
      const beam = BEAMS[i];
      const x = width * beam.x;
      const accent = i === this.pulseBank ? pulse : 0;
      const theta = Math.PI + beam.angle + (i === 0 ? sweep : -sweep) * 0.19;
      const tint = lerpHue(beam.hue, hue, 0.20);
      const g = ctx.createLinearGradient(x, y, x - Math.sin(theta) * length, y + Math.cos(theta) * length);
      g.addColorStop(0, color(tint, 73, 0.42));
      g.addColorStop(0.22, color(tint, 66, 0.36));
      g.addColorStop(0.68, color(tint, 61, 0.15));
      g.addColorStop(1, color(tint, 61, 0));
      ctx.fillStyle = g;
      ctx.globalAlpha = gain * (0.35 + 0.25 * accent);
      fillBeam(ctx, x, y, theta, 0.14, length);
      if (fullEffects || accent > 0.02) {
        ctx.globalAlpha = gain * (0.17 + 0.58 * accent);
        fillBeam(ctx, x, y, theta, 0.035, length);
      }
    }
    ctx.restore();
  }

  // Low scattering sits in front of the rock and water, behind the tree line.
  drawBasinMist(ctx, { width, height }, lakeY, { timeMs, hue, gain, reducedFlash, fullEffects }) {
    if (gain <= 0.01) return;
    const pulse = this.pulseAt(timeMs, reducedFlash);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < (fullEffects ? MIST_LAYERS.length : 1); i++) {
      const mist = MIST_LAYERS[i];
      const drift = reducedFlash ? 0 : 0.10 * Math.sin(this.phase + timeMs / (5500 - 720 * i) + i * 2.4);
      const rx = width * mist.width;
      const ry = height * mist.height;
      const lit = i === 0 ? pulse * 0.5 : i - 1 === this.pulseBank ? pulse : 0;
      const tint = lerpHue(mist.hue, hue, 0.30);
      const opacity = gain * (mist.opacity + 0.13 * lit);
      ctx.save();
      ctx.translate(width * (mist.x + drift), lakeY + height * mist.y);
      ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, color(tint, 77, opacity));
      g.addColorStop(0.45, color(tint, 68, opacity * 0.62));
      g.addColorStop(1, color(tint, 63, 0));
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    ctx.restore();
  }
}
