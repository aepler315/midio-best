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
  { x: 0.53, y: 0.005, width: 0.66, height: 0.040, hue: 201, opacity: 0.33 },
  { x: 0.19, y: 0.051, width: 0.43, height: 0.032, hue: 216, opacity: 0.35 },
  { x: 0.83, y: 0.072, width: 0.41, height: 0.040, hue: 271, opacity: 0.32 },
];
const WISPS = [
  { x: -0.25, y: 0.19, width: 0.36, height: 0.21 },
  { x: 0.18, y: -0.10, width: 0.46, height: 0.19 },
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
  drawBeams(ctx, { width, height }, lakeY, {
    timeMs, hue, gain, reducedFlash, fullEffects, stereoPan = 0, stereoSpread = 0, spectralBurst = 0,
  }) {
    if (gain <= 0.01) return;
    const pulse = this.pulseAt(timeMs, reducedFlash);
    const sweep = reducedFlash ? 0 : Math.sin(timeMs / 1900 + this.phase);
    // Steer both cones toward the louder side. A diffuse mix opens the
    // pair outward and short-lived spectral detail tightens each cone.
    // Leave the kick accents and all light levels alone.
    const aim = reducedFlash ? 0 : 0.29 * stereoPan;
    const opening = reducedFlash ? 0 : 0.30 * stereoSpread;
    const focus = reducedFlash ? 1 : 1 - 0.5 * clamp01(2 * spectralBurst);
    const y = lakeY - 0.012 * height;
    const length = height * 0.85;
    ctx.save();
    ctx.globalCompositeOperation = flashCompositeOp(reducedFlash);
    for (let i = 0; i < BEAMS.length; i++) {
      const beam = BEAMS[i];
      const x = width * beam.x;
      const accent = i === this.pulseBank ? pulse : 0;
      const theta = Math.PI + beam.angle + aim + (i === 0 ? 1 : -1) * (sweep * 0.19 - opening);
      const tint = lerpHue(beam.hue, hue, 0.20);
      const g = ctx.createLinearGradient(x, y, x - Math.sin(theta) * length, y + Math.cos(theta) * length);
      g.addColorStop(0, color(tint, 73, 0.42));
      g.addColorStop(0.22, color(tint, 66, 0.36));
      g.addColorStop(0.68, color(tint, 61, 0.15));
      g.addColorStop(1, color(tint, 61, 0));
      ctx.fillStyle = g;
      ctx.globalAlpha = gain * (0.35 + 0.25 * accent);
      fillBeam(ctx, x, y, theta, 0.14 * focus, length);
      if (fullEffects || accent > 0.02) {
        ctx.globalAlpha = gain * (0.17 + 0.58 * accent);
        fillBeam(ctx, x, y, theta, 0.035 * focus, length);
      }
    }
    ctx.restore();
  }

  // Low scattering sits in front of the rock and water, behind the tree line.
  drawBasinMist(ctx, { width, height }, lakeY, {
    timeMs, hue, gain, reducedFlash, fullEffects, cloud = 0, storm = 0,
  }) {
    if (gain <= 0.01) return;
    const pulse = this.pulseAt(timeMs, reducedFlash);
    const time = reducedFlash ? 0 : timeMs;
    const overcast = clamp01(0.55 * cloud + 0.45 * storm);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < (fullEffects ? MIST_LAYERS.length : 1); i++) {
      const mist = MIST_LAYERS[i];
      const phase = this.phase + i * 2.4 + time / (6900 - i * 1150);
      const x = width * (mist.x + (0.052 + 0.038 * i) * Math.sin(phase));
      const y = lakeY + height * (mist.y + 0.005 * Math.cos(phase * 1.6));
      const rx = width * mist.width;
      const ry = height * mist.height;
      const lit = i === 0 ? pulse * 0.5 : i - 1 === this.pulseBank ? pulse : 0;
      const tint = lerpHue(mist.hue, hue, 0.28 * (1 - overcast));
      const opacity = gain * (mist.opacity + 0.10 * overcast + 0.09 * lit);
      this._paintMist(ctx, x, y, rx, ry, tint, opacity);

      if (fullEffects) {
        for (const wisp of WISPS) {
          const curl = wisp.x + 0.14 * Math.sin(phase * 1.3 + wisp.x * 12);
          this._paintMist(ctx, x + rx * curl, y + ry * wisp.y,
            rx * wisp.width, ry * wisp.height, tint, opacity * (0.60 + 0.22 * lit));
        }
      }
    }
    ctx.restore();
  }

  _paintMist(ctx, x, y, rx, ry, tint, opacity) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color(tint, 78, opacity));
    g.addColorStop(0.45, color(tint, 68, opacity * 0.56));
    g.addColorStop(1, color(tint, 63, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
}
