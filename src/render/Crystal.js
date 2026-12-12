// Midio-5 #106's nine-point cut and scale. The hub is a pivot in flight,
// while the lower tip stays planted through elastic landings.
import { MIDIO_BODY, MIDIO_APOTHEOSIS_UNFOLDED, APOTHEOSIS_INDEX_MAP } from './meshes.js';
import { applyTransform } from './MeshDrawer.js';
import { clamp, clamp01 } from '../utils/math.js';

export const CRYSTAL_SCALE = 1.935;
const hub = MIDIO_BODY.vertices[0];

export function crystalPose(pose, hover, tilt, pulse, ensemble, motion = 1) {
  // A cos(flip) of zero used to collapse the crystal to a single line and
  // send it through the floor on the second half. Roll the turn about the
  // centroid, with a minimum projected thickness even at grazing angles.
  const sy = clamp(Math.abs(pose.scaleY) * pulse, 0.61, 1.13);
  const sx = clamp(pose.scaleX * pulse, 0.83, 1.55);
  const tiltX = (ensemble?.rotX(0) || 0) * motion;
  const tiltY = (ensemble?.rotY(0) || 0) * motion;
  const rotation = (pose.leanDeg + tilt) * Math.PI / 180;
  const transform = {
    tx: 0, ty: 0, rot: rotation,
    scaleX: sx * CRYSTAL_SCALE, scaleY: sy * CRYSTAL_SCALE,
    rotX: 0.66 * Math.sin(tiltX), rotY: 0.64 * Math.sin(tiltY),
  };
  const center = applyTransform(hub, transform);
  transform.tx = pose.midioDrawX - center.x;
  transform.ty = pose.midioY + Math.min(0, hover) + hub.y * transform.scaleY - center.y;
  return transform;
}

// Open along the prism's sides. Keep one connected rim throughout the
// transformation. Its original high/low points are the registration marks
// for all interpolated poses, including the rare earned transformation.
export function crystalCut(performer, apotheosis, energy, motion = 1) {
  const lead = performer?.leadStrength || 0;
  const pitch = performer?.leadPitch || 0;
  const opening = clamp01(apotheosis + 0.78 * lead) * motion;
  const mode = performer?.modal;
  const vertices = MIDIO_BODY.vertices.map((v, i) => {
    if (!i || i === 1 || i === 6) return v;
    const theta = Math.atan2(v.y - hub.y, v.x);
    const ring = mode?.energy > 0.05 ? clamp(mode.displacementAt(theta), -2, 2) : 0;
    const uncut = MIDIO_APOTHEOSIS_UNFOLDED.vertices[APOTHEOSIS_INDEX_MAP[i - 1]];
    const shoulder = (i === 2 || i === 9) ? 1 : 0;
    const x = v.x + (uncut.x - v.x) * opening + shoulder * opening * (Math.sign(v.x) * 3 + pitch * 2);
    return {
      x: x + Math.cos(theta) * ring * motion,
      y: v.y + opening * (pitch * v.x * 0.32 - 3 * shoulder)
        + Math.sin(theta) * ring * clamp01(energy) * motion,
    };
  });
  return { vertices, edges: MIDIO_BODY.edges };
}

export function drawCrystalFacets(ctx, mesh, transform, hue, charge, pitch, tSec) {
  const pts = mesh.vertices.map(v => applyTransform(v, transform));
  const center = pts[0];
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  const phase = tSec * 1.8 + pitch * Math.PI;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i], b = pts[i === pts.length - 1 ? 1 : i + 1];
    const shine = (0.5 + 0.5 * Math.cos(phase + i * 1.8)) ** 3;
    const tint = hue + 42 * Math.sin(i * 1.4 + pitch);
    const lightness = 21 + 28 * shine + 23 * charge;
    ctx.fillStyle = 'hsla(' + tint + ',95%,' + lightness + '%,' + (0.34 + shine * 0.28) + ')';
    ctx.beginPath();
    ctx.moveTo(center.x, center.y);
    ctx.lineTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Thin outer contours only. Discard near-duplicates so no internal brace or
// overlapping iris from a second crystal can be mistaken for a new figure.
export function drawCrystalWake(ctx, performer, pose, hue, nowMs) {
  const gold = performer.goldAfterimages;
  const frames = pose.airborne ? performer.afterimages : gold;
  if (!frames.length) return;
  let y = pose.midioY;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.55;
  ctx.strokeStyle = 'hsl(' + hue + ',90%,77%)';
  for (let i = frames.length - 1, n = 0; i >= 0 && n < 3; i--) {
    const f = frames[i];
    if (Math.abs(f.y - y) < 21 || nowMs - f.bornMs > 160) continue;
    y = f.y;
    n++;
    const tr = crystalPose({ ...f, midioDrawX: pose.midioDrawX - 10 * n, midioY: y, leanDeg: f.rot }, 0, 0, 1);
    ctx.globalAlpha = 0.26 * (1 - n / 4);
    ctx.beginPath();
    for (let k = 1; k < MIDIO_BODY.vertices.length; k++) {
      const p = applyTransform(MIDIO_BODY.vertices[k], tr);
      if (k === 1) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}
