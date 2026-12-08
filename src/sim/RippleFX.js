// Staggered echoes expand from each landing and two light wakes travel
// along the ground, with a brighter crest on strong impacts.
// Like ImpactFX, the rings are flattened against the ground and their
// pooled positions stay fixed in world space as the camera scrolls.
import { ObjectPool } from '../utils/ObjectPool.js';
import { clamp01, smoothstep } from '../utils/math.js';
import { hexToRgb } from '../utils/color.js';
import { capFlashAlpha, flashCompositeOp } from '../ui/Accessibility.js';

export const RIPPLE_RINGS = 3;
export const RIPPLE_RING_STAGGER_MS = 90;
export const RIPPLE_SQUASH = 0.28;
export const PUFF_COUNT = 7;
export const PUFF_LIFE_MS = 480;

/** Outward radius (px) of a ring at `ageMs` for landing intensity I (0..1):
 *  eased out (fast start, settling), scaling both the final radius and the
 *  life span with I so hard landings ripple farther and longer. */
export function rippleRadius(ageMs, I) {
  const life = rippleLifeMs(I);
  const u = clamp01(ageMs / life);
  const eased = 1 - (1 - u) * (1 - u) * (1 - u); // ease-out cubic
  return (60 + 180 * clamp01(I)) * eased;
}

export function rippleLifeMs(I) {
  return 700 + 300 * clamp01(I);
}

/** Ring opacity (0..1) across its life: starts bright, fades to 0 by the
 *  end of its life. */
export function rippleAlpha(ageMs, I) {
  const life = rippleLifeMs(I);
  const u = clamp01(ageMs / life);
  if (u >= 1) return 0;
  return (0.5 + 0.3 * clamp01(I)) * (1 - u) * (1 - u);
}

/** Outward distance (px) of the twin ground-line pulses at `ageMs`. */
export function groundPulseX(ageMs, I) {
  const life = 500 + 200 * clamp01(I);
  const u = clamp01(ageMs / life);
  return (90 + 160 * clamp01(I)) * (1 - (1 - u) * (1 - u));
}

/** One landing-puff mote's {dx, dy} offset from the landing point at
 *  `ageMs`, given its launch `angle` (radians, spread evenly around the
 *  boot) and landing intensity I -- a quick radial kick that arcs up then
 *  settles under a light "gravity", same eased-out cadence as the rest of
 *  RippleFX. Pure/testable. */
export function puffOffset(ageMs, angle, I) {
  const u = clamp01(ageMs / PUFF_LIFE_MS);
  const dist = (14 + 26 * clamp01(I)) * (1 - (1 - u) * (1 - u));
  const rise = 22 * clamp01(I) * Math.sin(u * Math.PI); // up then back down
  return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist * 0.35 - rise };
}

/** Puff mote opacity (0..1) across its life -- bright burst, fast fade. */
export function puffAlpha(ageMs, I) {
  const u = clamp01(ageMs / PUFF_LIFE_MS);
  if (u >= 1) return 0;
  return (0.35 + 0.35 * clamp01(I)) * (1 - u);
}

export class RippleFX {
  constructor() {
    this.rings = new ObjectPool(() => ({}), (o, i) => Object.assign(o, { age: 0 }, i), 12);
    this.pulses = new ObjectPool(() => ({}), (o, i) => Object.assign(o, { age: 0 }, i), 8);
    this.puffs = new ObjectPool(() => ({}), (o, i) => Object.assign(o, { age: 0 }, i), 8);
  }

  trigger(worldX, groundY, I, particleMul = 1) {
    const ringCount = Math.max(1, Math.round(RIPPLE_RINGS * particleMul));
    for (let i = 0; i < ringCount; i++) {
      this.rings.spawn({ wx: worldX, y: groundY, I, delayMs: i * RIPPLE_RING_STAGGER_MS, age: -i * RIPPLE_RING_STAGGER_MS });
    }
    this.pulses.spawn({ wx: worldX, y: groundY, I, showWake: particleMul >= 0.75 });
  }

  /** A biome-tinted burst of dust/snow/ember motes at a landing -- the
   *  world visibly answering back rather than just absorbing the impact.
   *  `color` is whatever the active biome's ambient particle color is
   *  (BiomeManager.currentParticleColor()); callers decide when a landing
   *  is "wet" (flood/puddle) instead and reach for a splash look via the
   *  same pool with a blue-toned color -- the puff itself doesn't know
   *  the difference. */
  landingPuff(worldX, groundY, I, color = '#ffffff', particleMul = 1) {
    const n = Math.max(2, Math.round(PUFF_COUNT * particleMul));
    for (let i = 0; i < n; i++) {
      const angle = -Math.PI / 2 + (i / n - 0.5) * Math.PI * 0.9;
      this.puffs.spawn({ wx: worldX, y: groundY, I, angle, color });
    }
  }

  update(dtMs) {
    const dtSec = dtMs / 1000;
    this.rings.step(dtSec, (o, dt) => { o.age += dt * 1000; return o.age < rippleLifeMs(o.I); });
    this.pulses.step(dtSec, (o, dt) => { o.age += dt * 1000; return o.age < 500 + 200 * clamp01(o.I); });
    this.puffs.step(dtSec, (o, dt) => { o.age += dt * 1000; return o.age < PUFF_LIFE_MS; });
  }

  /** The optional terrain sampler pins the wakes to live ground heights.
   *  Without it, they travel along the landing's original ground plane. */
  draw(ctx, worldX, originX, reducedFlash, canvasWidth = Infinity, { groundField = null, color = '#f4bc73' } = {}) {
    const toScreen = (wx) => wx - worldX + originX;
    const inView = (x, margin) => x > -margin && x < canvasWidth + margin;
    const { r, g, b } = hexToRgb(color ?? '#f4bc73');
    const tint = `${r},${g},${b}`;
    ctx.save();
    ctx.globalCompositeOperation = flashCompositeOp(reducedFlash);

    for (const r of this.rings.active) {
      if (r.age < 0) continue; // staggered start not yet reached
      const alpha = rippleAlpha(r.age, r.I) * (0.19 + 0.20 * clamp01(r.I));
      if (alpha <= 0.005) continue;
      const radius = rippleRadius(r.age, r.I);
      const x = toScreen(r.wx);
      if (!inView(x, radius)) continue;
      ctx.strokeStyle = `rgba(${tint},${capFlashAlpha(alpha, reducedFlash)})`;
      ctx.lineWidth = Math.max(0.6, 1.8 * (1 - r.age / rippleLifeMs(r.I)));
      ctx.beginPath();
      ctx.ellipse(x, r.y, radius, radius * RIPPLE_SQUASH, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const p of this.pulses.active) {
      const I = clamp01(p.I);
      const life = 500 + 200 * I;
      const u = clamp01(p.age / life);
      const weight = smoothstep(0.61, 0.92, I);
      const onset = smoothstep(0, 55, p.age);
      const alpha = capFlashAlpha(onset * (1 - u) ** 1.5 * (0.24 + 0.40 * I), reducedFlash);
      if (alpha <= 0.005) continue;
      const dist = groundPulseX(p.age, p.I);
      const x = toScreen(p.wx);
      if (!inView(x, dist + 3)) continue;
      const length = Math.min(dist, 9 + 17 * I + 54 * weight);
      const wakeHeight = (3 + 13 * weight) * (1 - 0.5 * u);
      for (const direction of [-1, 1]) {
        const head = direction * dist;
        const tail = head - direction * length;
        const mid = tail + (head - tail) * 0.72;
        const headY = (groundField?.heightAt(p.wx + head) ?? p.y) - 1;
        const tailY = (groundField?.heightAt(p.wx + tail) ?? p.y) - 1;
        const midY = (groundField?.heightAt(p.wx + mid) ?? p.y) - 1;

        ctx.strokeStyle = `rgba(${tint},${alpha})`;
        if (weight > 0.02) {
          const grad = ctx.createLinearGradient(x + tail, 0, x + head, 0);
          grad.addColorStop(0, `rgba(${tint},0)`);
          grad.addColorStop(0.62, `rgba(${tint},${alpha * 0.38})`);
          grad.addColorStop(0.90, `rgba(${tint},${alpha})`);
          grad.addColorStop(1, `rgba(${tint},${alpha * 0.72})`);
          ctx.strokeStyle = grad;
          if (p.showWake && !reducedFlash) {
            ctx.fillStyle = grad;
            ctx.globalAlpha = 0.43 * weight;
            ctx.beginPath();
            ctx.moveTo(x + tail, tailY);
            ctx.quadraticCurveTo(x + mid, midY - wakeHeight, x + head, headY);
            ctx.lineTo(x + mid, midY);
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        ctx.lineWidth = 0.85 + weight * (1.35 - 0.55 * u);
        ctx.beginPath();
        ctx.moveTo(x + tail, tailY);
        ctx.lineTo(x + mid, midY);
        ctx.lineTo(x + head, headY);
        ctx.stroke();
      }
    }

    for (const puff of this.puffs.active) {
      const alpha = puffAlpha(puff.age, puff.I);
      if (alpha <= 0.005) continue;
      const { dx, dy } = puffOffset(puff.age, puff.angle, puff.I);
      if (!inView(toScreen(puff.wx) + dx, 8)) continue;
      const r = 2 + 2.5 * clamp01(puff.I);
      ctx.fillStyle = puff.color;
      ctx.globalAlpha = capFlashAlpha(alpha, reducedFlash);
      ctx.beginPath();
      ctx.arc(toScreen(puff.wx) + dx, puff.y + dy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
