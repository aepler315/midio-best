// The title stage layers a geometric twilight, searchlights in suspended mist,
// the trio on a lit floor, and near-field dust. The light cues follow the
// backdrop clock since this stage is visible before a song starts.
import { MIDIO_MESH, BROSHI_BODY, BROSHI_HEAD, BROSHI_EYE, BROSHI_TAIL, MIDASUS_MESH } from '../render/meshes.js';
import { computeRestLengths, drawMeshPart } from '../render/MeshDrawer.js';
import { spectralHue } from '../render/stellar.js';
import { MIDIO_IDENTITY_HUE, broshiSurfaceHue, midasusSurfaceHue } from '../render/ColorLaw.js';
import { spectralTokens } from '../render/spectral.js';
import { mulberry32 } from '../utils/math.js';

export const STAR_COUNT = 355;
export const NEBULA_COUNT = 3;
const LIGHT_CUE_PERIOD = 8;
const SEARCHLIGHTS = [
  { x: 0.09, y: 0.28, aim: 0.27, hue: 186, cue: 0.16, phase: 0.4 },
  { x: 0.844, moon: true, aim: 0.74, hue: 300, cue: 0.46, phase: 2.3 },
  { x: 0.23, y: 0.1, aim: 0.50, hue: 253, cue: 0.77, phase: 4.1 },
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

/** Logical units keep wire widths and cast proportions identical across
 *  render presets. Portrait screens leave extra room for the controls. */
export function titleView(width, height) {
  const unit = Math.min(width / 1280, height / 720);
  return { width: width / unit, height: height / unit };
}

export function trioLayout(w = 1280, h = 720) {
  const portrait = w <= h;
  const scale = portrait ? 1.45 : 1;
  const floor = h * (portrait ? 0.68 : 0.804);
  return {
    midasus: { x: w * 0.745, y: floor - 94 * scale, scale: 5.0 * scale },
    midio:   { x: w * 0.5, y: floor - 5, scale: 1.72 * scale },
    broshi:  { x: w * 0.266, y: floor, scale: 2.03 * scale },
  };
}

/** Build the deterministic starfield + nebula layout for a given seed. */
export function buildBackdropLayout(seed = 1, w = 1280, h = 720) {
  const rand = mulberry32(seed >>> 0);
  const stars = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    stars.push({
      x: rand() * w,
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
    this.seed = seed;
    // Midio retains his identity hue as the other performers pick up the tonic.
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
    // Only the title canvas fills the viewport. Compensate its two CSS
    // scales before drawing, so wide and portrait views both keep circles round.
    const cw = ctx.canvas.clientWidth || this.width;
    const ch = ctx.canvas.clientHeight || this.height;
    if (this.cw !== cw || this.ch !== ch) {
      this.cw = cw;
      this.ch = ch;
      this.view = titleView(cw, ch);
      this.layout = buildBackdropLayout(this.seed, this.view.width, this.view.height);
      this.trio = trioLayout(this.view.width, this.view.height);
      this.moonY = this.view.width / this.view.height < 1.3 ? 0.064 : 0.239;
    }
    const { width: w, height: h } = this.view;
    const time = reducedFlash ? 0 : tSec;
    ctx.save();
    ctx.scale(this.width / w, this.height / h);
    this._drawAtmosphere(ctx, time);
    if (!minimalEffects) this._drawNebula(ctx, time);
    this._drawStars(ctx, time);
    if (!minimalEffects) this._drawConstellations(ctx, time);
    this._drawCrescent(ctx);
    this._drawRidges(ctx, time, minimalEffects);
    this._drawStageFloor(ctx);
    const lights = minimalEffects ? null : this._drawSearchlights(ctx, time, reducedFlash);
    this._drawTrio(ctx, time, lights);
    if (!minimalEffects) this._drawForeground(ctx, time);
    ctx.restore();
  }

  _drawAtmosphere(ctx, time) {
    const { width: w, height: h } = this.view;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#080822');
    sky.addColorStop(0.29, '#211443');
    sky.addColorStop(0.52, '#633380');
    sky.addColorStop(0.68, '#ff92ca');
    sky.addColorStop(1, '#090828');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const drift = Math.sin(time * 0.18) * w * 0.045;
    paintGlow(ctx, w * 0.07 + drift, h * 0.47, w * 0.53, h * 0.47, 197, 53, 0.56);
    paintGlow(ctx, w * 0.92 - drift, h * 0.43, w * 0.38, h * 0.53, 311, 57, 0.52);
    paintGlow(ctx, w * 0.49, h * 0.58, w * 0.49, h * 0.15, 340, 69, 0.42);
  }

  _drawCrescent(ctx) {
    const { width: w, height: h } = this.view;
    const x = w * 0.844, y = h * this.moonY;
    const radius = Math.min(w * 0.084, h * this.moonY * 0.53);
    paintGlow(ctx, x, y, 2.3 * radius, 2.3 * radius, 313, 73, 0.55);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.36);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    const disk = ctx.createLinearGradient(0, -radius, 0, radius);
    disk.addColorStop(0, '#49377c');
    disk.addColorStop(1, '#d765bd');
    ctx.fillStyle = disk;
    ctx.fill();
    ctx.strokeStyle = '#f9acff99';
    ctx.stroke();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ffd0ed';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.moveTo(radius * 0.75, -radius * 0.09);
    ctx.arc(-radius * 0.33, -radius * 0.09, radius * 1.08, 0, Math.PI * 2);
    ctx.fill('evenodd');
    ctx.restore();
    ctx.strokeStyle = '#ffd7ffa1';
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.76, radius * 0.25, 0, -0.986, Math.PI + 0.986);
    ctx.stroke();
    ctx.restore();
  }

  _drawRidges(ctx, time, minimal) {
    const { width: w, height: h } = this.view;
    const floor = this.trio.broshi.y;
    const profile = [
      [0.685, 0.105, '#ef9bd66b', '#873e9b', '#ffc7fb'],
      [0.77, 0.115, '#7444a8', '#412573', '#ff90ee'],
      [0.86, 0.091, '#382960', '#1e1746', '#b799ff'],
      [0.95, 0.050, '#1d1b42', '#100f31', '#8792e7'],
    ];
    for (const [i, [level, height, top, bottom, rim]] of profile.entries()) {
      const ridge = new Path2D();
      for (let x = 0; x <= w + 10; x += 10) {
        const u = x / w;
        const a = 18 * u + time * 0.12 * (i + 1) + i * 3.7;
        const wave = (Math.sin(a) + 0.4 * Math.sin(a * 1.8)) * 0.5;
        const jag = i ? Math.sin(a * 4.1) * 0.18 + Math.sin(a * 10.9) * 0.09 : 0;
        // The same shallow central valley leaves room for the file
        // prompt on a phone without burying the cast in the title.
        const depth = w <= h ? 0.73 : 1;
        const y = floor * (level - height * (wave + jag + 0.85 * Math.cos(6.28 * u)) * depth + (1 - depth) * 0.22);
        ridge.lineTo(x, y);
      }
      const body = ctx.createLinearGradient(0, floor * (level - height), 0, floor);
      body.addColorStop(0, top);
      body.addColorStop(1, bottom);
      const land = new Path2D(ridge);
      land.lineTo(w + 10, floor + 1);
      land.lineTo(0, floor + 1);
      ctx.fillStyle = body;
      ctx.fill(land);
      ctx.strokeStyle = rim;
      ctx.lineWidth = i ? 1.2 : 2;
      ctx.stroke(ridge);
      if (!minimal && i === 0) {
        ctx.save();
        ctx.clip(land);
        ctx.globalAlpha = 0.24;
        ctx.lineWidth = 1;
        for (let line = 0; line < 9; line++) {
          ctx.translate(0, line + 4);
          ctx.stroke(ridge);
        }
        ctx.restore();
      }
    }
  }

  _drawStageFloor(ctx) {
    const { width: w, height: h } = this.view;
    const trio = this.trio;
    const floorY = trio.broshi.y;
    const floor = ctx.createLinearGradient(0, floorY, 0, h);
    floor.addColorStop(0, '#402d73');
    floor.addColorStop(0.35, '#18133f');
    floor.addColorStop(1, '#07071d');
    ctx.fillStyle = floor;
    ctx.fillRect(0, floorY, w, h - floorY);

    ctx.fillStyle = '#8df5ffb0';
    ctx.fillRect(0, floorY, w, 1.8);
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

    for (const [position, hue] of [[trio.midasus, midasusSurfaceHue(0)], [trio.broshi, broshiSurfaceHue(0)], [trio.midio, MIDIO_IDENTITY_HUE]]) {
      const y = floorY + 5;
      const radius = w * (0.024 + 0.054 * position.y / h);
      paintGlow(ctx, position.x, y, radius * 1.7, h * 0.030, hue, 67, 0.46);
      ctx.strokeStyle = `hsla(${hue},85%,76%,0.24)`;
      ctx.beginPath();
      ctx.ellipse(position.x, y, radius, h * 0.013, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawSearchlights(ctx, time, reducedFlash) {
    const { width: w, height: h } = this.view;
    const lights = [];
    for (const lamp of SEARCHLIGHTS) {
      const x = w * lamp.x;
      const y = h * (lamp.moon ? this.moonY : lamp.y);
      const endX = w * (lamp.aim + Math.sin(time * 0.42 + lamp.phase) * 0.13);
      const endY = this.trio.broshi.y;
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

      const radius = 7 + flare * 14;
      paintGlow(ctx, x, y, radius * 4.5, radius, lamp.hue, 82, 0.66);
      paintGlow(ctx, x, y, radius, radius * 2.7, lamp.hue, 91, 0.82);
      lights.push({ x, y, hueDeg: lamp.hue, intensity: 0.48 + flare * 0.52, radius: h * 0.75 });
    }
    return lights;
  }

  _drawForeground(ctx, time) {
    const { width: w, height: h } = this.view;
    const drift = Math.sin(time * 0.24) * w * 0.14;
    paintGlow(ctx, w * 0.27 + drift, h * 0.91, w * 0.49, h * 0.07, 195, 50, 0.16);
    paintGlow(ctx, w * 0.82 - drift, h * 0.78, w * 0.29, h * 0.05, 257, 62, 0.19);
    for (const mote of this.layout.dust) {
      const x = w * ((1 + mote.x + time * (0.006 + mote.depth * 0.018)) % 1);
      const y = h * (mote.y + Math.sin(time * 0.38 + mote.phase) * (0.008 + mote.depth * 0.021));
      const radius = 0.6 + mote.depth * 2.4;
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
      ctx.fillRect(0, 0, this.view.width, this.view.height);
    }
  }

  _drawConstellations(ctx, time) {
    const { width: w, height: h } = this.view;
    const points = [[0, .15], [.06, .10], [.096, .17], [.17, .195], [.148, .077], [.06, .10]];
    ctx.strokeStyle = 'rgba(165,215,255,0.34)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x * w, h * y);
    ctx.stroke();
    for (const [x, y] of points.slice(1, -1)) {
      const r = 2.5 + 0.6 * Math.sin(time + x * 20);
      paintGlow(ctx, x * w, h * y, 6 * r, 6 * r, 200, 74, 0.68);
      ctx.fillStyle = '#f7f5ff';
      ctx.beginPath();
      ctx.arc(x * w, h * y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawStars(ctx, tSec) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.layout.stars) {
      if (s.y >= this.trio.broshi.y) continue;
      const tw = 0.5 + 0.5 * Math.sin(tSec * s.speed * 2 + s.phase);
      const alpha = 0.31 + 0.49 * tw;
      ctx.fillStyle = `hsla(${s.hue.toFixed(0)},34%,${(78 + 14 * tw).toFixed(0)}%,${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, (0.22 + s.r) * (0.7 + 0.5 * tw), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawTrio(ctx, tSec, lights) {
    // The trio drift slowly and breathe -- the same "always slightly alive"
    // pulse the characters carry in-game, so the title reads as a stage
    // they're already standing on.
    const breathe = (phase) => 1 + 0.03 * Math.sin(tSec * 1.6 + phase);
    const driftY = (phase) => Math.sin(tSec * 0.4 + phase) * 6;
    const rot = (h) => (((h + this._titleShift) % 360) + 360) % 360;
    const layout = this.trio;
    const stroke = this.view.width <= this.view.height
      ? { widthBase: 3.2, widthGlow: 2.9 } : {};
    const outline = { color: 'rgba(10,7,31,0.72)', widthAdd: 1.5 };

    // Midasus and her three orbiters.
    const midasusHue = midasusSurfaceHue(rot(spectralHue(0)));
    const mx = layout.midasus.x, my = layout.midasus.y + driftY(0);
    const mScale = layout.midasus.scale * breathe(0);
    paintGlow(ctx, mx, my, 18 * mScale, 18 * mScale, midasusHue, 72, 0.42);
    drawMeshPart(ctx, MIDASUS_MESH, this._midasusRest, {
      tx: mx, ty: my, rot: tSec * 0.1, scaleX: mScale, scaleY: mScale,
    }, midasusHue, { satBase: 58, lightBase: 70, ...stroke, outline, lights });

    for (let i = 0; i < 3; i++) {
      const a = tSec * 0.87 + i * Math.PI * 2 / 3;
      const x = mx + 13 * mScale * Math.cos(a);
      const y = my + 6 * mScale * Math.sin(a) + (x - mx) * 0.34;
      paintGlow(ctx, x, y, 12, 12, midasusHue, 80, 0.8);
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#fff7ed';
      ctx.fill();
    }

    // Midio: the crystal-obelisk, center-front of the stage.
    const midioHue = MIDIO_IDENTITY_HUE;
    const jx = layout.midio.x, jy = layout.midio.y + driftY(1.3);
    const jScale = layout.midio.scale * breathe(1.3);
    paintGlow(ctx, jx, jy - 30 * jScale, 38 * jScale, 50 * jScale, midioHue, 70, 0.56);
    drawMeshPart(ctx, MIDIO_MESH, this._midioRest, {
      tx: jx, ty: jy, rot: Math.sin(tSec * 0.3) * 0.06, scaleX: jScale, scaleY: jScale,
    }, midioHue, { satBase: 60, lightBase: 68, ...stroke, outline });

    // Broshi: the comet star, stage-left, raked forward.
    const broshiHue = broshiSurfaceHue(rot(spectralHue(2)));
    const bx = layout.broshi.x, by = layout.broshi.y - 3;
    const bScale = layout.broshi.scale * breathe(2.1);
    const group = { tx: bx, ty: by, rot: 0.12, scaleX: bScale, scaleY: bScale };
    paintGlow(ctx, bx, by - 15 * bScale, 44 * bScale, 27 * bScale, broshiHue, 72, 0.5);
    drawMeshPart(ctx, BROSHI_BODY, this._broshiBodyRest, group, broshiHue, { satBase: 40, lightBase: 66, ...stroke, outline, lights });
    drawMeshPart(ctx, BROSHI_HEAD, this._broshiHeadRest, group, broshiHue, { satBase: 40, lightBase: 66, ...stroke, outline, lights });
    drawMeshPart(ctx, BROSHI_EYE, this._broshiEyeRest, group, broshiHue, { satBase: 30, lightBase: 15, alpha: 0.9 });
    drawMeshPart(ctx, BROSHI_TAIL, this._broshiTailRest, group, broshiHue - 10, { satBase: 24, lightBase: 48, widthBase: 1.2 });
  }
}
