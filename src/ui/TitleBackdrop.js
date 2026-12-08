// The title stage layers a distant galaxy, searchlights in suspended mist,
// the trio on a lit floor, and near-field dust. The light cues follow the
// backdrop clock since this stage is visible before a song starts.
import { MIDIO_MESH, BROSHI_BODY, BROSHI_HEAD, BROSHI_EYE, BROSHI_TAIL, MIDASUS_MESH } from '../render/meshes.js';
import { computeRestLengths, drawMeshPart, drawGlowHalo } from '../render/MeshDrawer.js';
import { spectralHue } from '../render/stellar.js';
import { MIDIO_IDENTITY_HUE, broshiSurfaceHue, midasusSurfaceHue } from '../render/ColorLaw.js';
import { spectralTokens } from '../render/spectral.js';
import { drawGalacticPlane, drawRingSystem } from '../render/StellarSystem.js';
import { mulberry32 } from '../utils/math.js';

export const STAR_COUNT = 140;
export const NEBULA_COUNT = 3;
const LIGHT_CUE_PERIOD = 8;
const SEARCHLIGHTS = [
  { x: 0.12, y: 0.24, aim: 0.31, floor: 0.88, hue: 186, cue: 0.16, phase: 0.4 },
  { x: 0.93, y: 0.40, aim: 0.73, floor: 0.81, hue: 38, cue: 0.46, phase: 2.3 },
  { x: 0.06, y: 0.50, aim: 0.50, floor: 0.98, hue: 273, cue: 0.77, phase: 4.1 },
];

function paintGlow(ctx, x, y, rx, ry, hue, light, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, `hsla(${hue},85%,${light}%,${alpha})`);
  glow.addColorStop(0.35, `hsla(${hue},85%,${light}%,${alpha * 0.44})`);
  glow.addColorStop(1, `hsla(${hue},85%,${light}%,0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/** Where the trio stands on the title stage. Kept in the lower band so
 *  they read around (not under) the title card, which sits top-center. */
export function trioLayout(w = 1280, h = 720) {
  return {
    midasus: { x: w * 0.78, y: h * 0.70, scale: 3.1 },
    midio:   { x: w * 0.50, y: h * 0.90, scale: 2.2 },
    broshi:  { x: w * 0.22, y: h * 0.80, scale: 1.9 },
  };
}

/** Build the deterministic starfield + nebula layout for a given seed. */
export function buildBackdropLayout(seed = 1, w = 1280, h = 720) {
  const rand = mulberry32(seed >>> 0);
  const stars = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    stars.push({
      x: rand() * w,
      // Full stage: the trio is wireframe, so stars behind them still read
      // as sky. A 0.72 cut left the lower third empty and the field looked
      // like a cluster hovering in the middle of the title.
      y: rand() * h,
      r: 0.3 + rand() ** 3 * 1.1,
      phase: rand() * Math.PI * 2,
      speed: 0.6 + rand() * 1.4,
      hue: rand() < 0.42 ? 36 : 206 + rand() * 14,
    });
  }
  const nebulae = [];
  for (let i = 0; i < NEBULA_COUNT; i++) {
    nebulae.push({
      x: rand() * w,
      y: rand() * h * 0.6,
      r: 120 + rand() * 160,
      hue: rand() < 0.6 ? 209 : 34,
      alpha: 0.05 + rand() * 0.05,
    });
  }
  const dust = Array.from({ length: 38 }, () => ({
    x: rand(),
    y: 0.35 + rand() * 0.62,
    depth: rand() ** 2,
    phase: rand() * Math.PI * 2,
    hue: rand() < 0.65 ? 192 : 35,
  }));
  return { stars, nebulae, dust };
}

export class TitleBackdrop {
  constructor({ seed = 1, width = 1280, height = 720, tonic = null } = {}) {
    this.width = width;
    this.height = height;
    this.layout = buildBackdropLayout(seed, width, height);
    // One Spectrum: the trio glyphs key to the song's tonic like the
    // in-game characters. Null tonic (no song yet) keeps the classic
    // fixed hues -- the title screen is its own calm place.
    this.tonic = tonic;
    if (tonic != null) {
      const t = spectralTokens({ tonic, biome: null, anchorHue: 0 });
      this._titleShift = t.shiftDeg;
    } else {
      this._titleShift = 0;
    }
    // Precompute rest lengths once (the sim does the same per character).
    this._midioRest = computeRestLengths(MIDIO_MESH);
    this._broshiBodyRest = computeRestLengths(BROSHI_BODY);
    this._broshiHeadRest = computeRestLengths(BROSHI_HEAD);
    this._broshiEyeRest = computeRestLengths(BROSHI_EYE);
    this._broshiTailRest = computeRestLengths(BROSHI_TAIL);
    this._midasusRest = computeRestLengths(MIDASUS_MESH);
  }

  draw(ctx, tSec, { reducedFlash = false, minimalEffects = false } = {}) {
    const { width: w, height: h } = this;
    const time = reducedFlash ? 0 : tSec;
    ctx.save();
    if (!minimalEffects) this._drawAtmosphere(ctx, time);
    if (!drawGalacticPlane(ctx, w, h, 1)) this._drawNebula(ctx, time);
    this._drawStars(ctx, time);
    drawRingSystem(ctx, w * 0.835, h * 0.265, Math.min(w * 0.042, h * 0.087), time);
    if (!minimalEffects) this._drawStageFloor(ctx);
    const lights = minimalEffects ? null : this._drawSearchlights(ctx, time, reducedFlash);
    this._drawTrio(ctx, time, lights);
    if (!minimalEffects) this._drawForeground(ctx, time);
    ctx.restore();
  }

  _drawAtmosphere(ctx, time) {
    const { width: w, height: h } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#060916');
    sky.addColorStop(0.48, '#101426');
    sky.addColorStop(1, '#0d2430');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const drift = Math.sin(time * 0.18) * w * 0.045;
    paintGlow(ctx, w * 0.16 + drift, h * 0.37, w * 0.47, h * 0.72, 198, 37, 0.54);
    paintGlow(ctx, w * 0.88 - drift, h * 0.52, w * 0.42, h * 0.58, 280, 47, 0.38);
    paintGlow(ctx, w * 0.49, h * 0.66, w * 0.72, h * 0.13, 180, 68, 0.27);
  }

  _drawStageFloor(ctx) {
    const { width: w, height: h } = this;
    const floorY = h * 0.64;
    const floor = ctx.createLinearGradient(0, floorY, 0, h);
    floor.addColorStop(0, 'rgba(7,12,25,0)');
    floor.addColorStop(0.42, 'rgba(7,12,25,0.48)');
    floor.addColorStop(1, 'rgba(4,8,22,0.92)');
    ctx.fillStyle = floor;
    ctx.fillRect(0, floorY, w, h - floorY);

    // The lines fan out and separate as they approach the camera.
    const grid = ctx.createLinearGradient(0, floorY, 0, h);
    grid.addColorStop(0, 'rgba(121,182,232,0)');
    grid.addColorStop(0.62, 'rgba(121,182,232,0.23)');
    grid.addColorStop(1, 'rgba(121,182,232,0.045)');
    ctx.strokeStyle = grid;
    ctx.lineWidth = Math.max(0.5, h / 900);
    ctx.beginPath();
    for (let i = -6; i <= 6; i++) {
      ctx.moveTo(w * (0.5 + i * 0.012), floorY);
      ctx.lineTo(w * (0.5 + i * 0.16), h);
    }
    for (let i = 1; i <= 5; i++) {
      const y = floorY + (h - floorY) * (i / 5.5) ** 2;
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(w * 0.5, y + (y - floorY) * 0.08, w, y);
    }
    ctx.stroke();

    const trio = trioLayout(w, h);
    for (const [position, hue] of [[trio.midasus, 37], [trio.broshi, 25], [trio.midio, MIDIO_IDENTITY_HUE]]) {
      const y = position.y + h * 0.067;
      const radius = w * (0.024 + 0.054 * position.y / h);
      paintGlow(ctx, position.x, y, radius * 1.7, h * 0.030, hue, 67, 0.46);
      ctx.strokeStyle = `hsla(${hue},85%,76%,0.24)`;
      ctx.beginPath();
      ctx.ellipse(position.x, y, radius, h * 0.013, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawSearchlights(ctx, time, reducedFlash) {
    const { width: w, height: h } = this;
    const lights = [];
    for (const lamp of SEARCHLIGHTS) {
      const x = w * lamp.x;
      const y = h * lamp.y;
      const endX = w * (lamp.aim + Math.sin(time * 0.42 + lamp.phase) * 0.13);
      const endY = h * lamp.floor;
      const halfWidth = w * 0.105;
      const phase = (time / LIGHT_CUE_PERIOD + 1 - lamp.cue) % 1;
      const flare = reducedFlash ? 0 : Math.max(0, 1 - Math.abs(phase - 0.08) / 0.08) ** 2;

      paintGlow(ctx, endX, endY, halfWidth * 1.5, h * 0.026, lamp.hue, 64, 0.19 + flare * 0.26);
      ctx.save();
      // Shear a soft cone so it keeps the same footprint as the light moves.
      const height = endY - y;
      const slope = (endX - x) / height;
      ctx.transform(1, 0, slope, 1, x, y);
      const halfAngle = Math.atan2(halfWidth, height);
      const arc = halfAngle / Math.PI;
      const beam = ctx.createConicGradient(Math.PI / 2 - halfAngle, 0, 0);
      const clear = `hsla(${lamp.hue},88%,71%,0)`;
      beam.addColorStop(0, clear);
      beam.addColorStop(arc * 0.5, `hsla(${lamp.hue},88%,71%,${0.23 + flare * 0.31})`);
      beam.addColorStop(arc, clear);
      beam.addColorStop(1, clear);
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(halfWidth, height);
      ctx.quadraticCurveTo(0, height + h * 0.025, -halfWidth, height);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const radius = h * (0.011 + flare * 0.025);
      paintGlow(ctx, x, y, radius * 4.5, radius, lamp.hue, 82, 0.66);
      paintGlow(ctx, x, y, radius, radius * 2.7, lamp.hue, 91, 0.82);
      lights.push({ x, y, hueDeg: lamp.hue, intensity: 0.48 + flare * 0.52, radius: h * 0.75 });
    }
    return lights;
  }

  _drawForeground(ctx, time) {
    const { width: w, height: h } = this;
    const drift = Math.sin(time * 0.24) * w * 0.14;
    paintGlow(ctx, w * 0.27 + drift, h * 0.91, w * 0.49, h * 0.07, 195, 50, 0.16);
    paintGlow(ctx, w * 0.82 - drift, h * 0.78, w * 0.29, h * 0.05, 257, 62, 0.19);
    for (const mote of this.layout.dust) {
      const x = w * ((1 + mote.x + time * (0.006 + mote.depth * 0.018)) % 1);
      const y = h * (mote.y + Math.sin(time * 0.38 + mote.phase) * (0.008 + mote.depth * 0.021));
      const radius = h * (0.0008 + mote.depth * 0.0031);
      const alpha = (0.08 + mote.depth * 0.26) * (0.76 + 0.24 * Math.sin(time + mote.phase));
      ctx.fillStyle = `hsla(${mote.hue},80%,79%,${alpha})`;
      ctx.beginPath();
      ctx.ellipse(x, y, radius * (1 + mote.depth), radius, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawNebula(ctx, tSec) {
    for (const n of this.layout.nebulae) {
      const drift = Math.sin(tSec * 0.05 + n.hue) * 18;
      const g = ctx.createRadialGradient(n.x + drift, n.y, 0, n.x + drift, n.y, n.r);
      g.addColorStop(0, `hsla(${n.hue.toFixed(0)},60%,55%,${n.alpha.toFixed(3)})`);
      g.addColorStop(1, 'hsla(0,0%,0%,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  _drawStars(ctx, tSec) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.layout.stars) {
      const tw = 0.5 + 0.5 * Math.sin(tSec * s.speed * 2 + s.phase);
      const alpha = 0.19 + 0.33 * tw;
      ctx.fillStyle = `hsla(${s.hue.toFixed(0)},34%,${(78 + 14 * tw).toFixed(0)}%,${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (0.7 + 0.5 * tw), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawTrio(ctx, tSec, lights) {
    // The trio drift slowly and breathe -- the same "always slightly alive"
    // pulse the characters carry in-game, so the title reads as a stage
    // they're already standing on, not a poster. Under One Spectrum the
    // glyphs' hues all shift by the title's key shift as one body.
    //
    // They stand in the lower band (see trioLayout): the title card used
    // to cover the old center-stage placement completely, so the living
    // glyphs were drawn and then immediately hidden by an opaque panel.
    const breathe = (phase) => 1 + 0.03 * Math.sin(tSec * 1.6 + phase);
    const driftY = (phase) => Math.sin(tSec * 0.4 + phase) * 6;
    const rot = (h) => (((h + this._titleShift) % 360) + 360) % 360;
    const layout = trioLayout(this.width, this.height);

    // Midasus: the hexagram, stage-right.
    const midasusHue = midasusSurfaceHue(rot(spectralHue(0)));
    const mx = layout.midasus.x, my = layout.midasus.y + driftY(0);
    const mScale = layout.midasus.scale * breathe(0);
    drawGlowHalo(ctx, mx, my, 30 * mScale, 30 * mScale, midasusHue, 0.5, { sat: 58, light: 78 });
    drawMeshPart(ctx, MIDASUS_MESH, this._midasusRest, {
      tx: mx, ty: my, rot: tSec * 0.1, scaleX: mScale, scaleY: mScale,
    }, midasusHue, { satBase: 58, lightBase: 70, outline: true, lights });

    // Midio: the crystal-obelisk, center-front of the stage.
    const midioHue = MIDIO_IDENTITY_HUE;
    const jx = layout.midio.x, jy = layout.midio.y + driftY(1.3);
    const jScale = layout.midio.scale * breathe(1.3);
    drawGlowHalo(ctx, jx, jy, 26 * jScale, 30 * jScale, midioHue, 0.45, { sat: 60, light: 76 });
    drawMeshPart(ctx, MIDIO_MESH, this._midioRest, {
      tx: jx, ty: jy, rot: Math.sin(tSec * 0.3) * 0.06, scaleX: jScale, scaleY: jScale,
    }, midioHue, { satBase: 60, lightBase: 68, outline: true });

    // Broshi: the comet star, stage-left, raked forward.
    const broshiHue = broshiSurfaceHue(rot(spectralHue(2)));
    const bx = layout.broshi.x, by = layout.broshi.y + driftY(2.1);
    const bScale = layout.broshi.scale * breathe(2.1);
    const group = { tx: bx, ty: by, rot: 0.12, scaleX: bScale, scaleY: bScale };
    drawGlowHalo(ctx, bx, by, 30 * bScale, 24 * bScale, broshiHue, 0.4, { sat: 34, light: 78 });
    drawMeshPart(ctx, BROSHI_BODY, this._broshiBodyRest, group, broshiHue, { satBase: 40, lightBase: 66, outline: true, lights });
    drawMeshPart(ctx, BROSHI_HEAD, this._broshiHeadRest, group, broshiHue, { satBase: 40, lightBase: 66, outline: true, lights });
    drawMeshPart(ctx, BROSHI_EYE, this._broshiEyeRest, group, broshiHue, { satBase: 30, lightBase: 15, alpha: 0.9 });
    drawMeshPart(ctx, BROSHI_TAIL, this._broshiTailRest, group, broshiHue - 10, { satBase: 24, lightBase: 48, widthBase: 1.2 });
  }
}
