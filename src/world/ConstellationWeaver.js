// Melody notes seed a figure one star at a time and then ink its edges.
// Finished figures cool into a permanent chart for the current song.
import { mulberry32, clamp01 } from '../utils/math.js';
import { capFlashAlpha } from '../ui/Accessibility.js';
import { placeGlyph } from './LyricGlyph.js';

// Terrain occludes the lower sky. Fade into the horizon so a stroke never
// seems to end abruptly on a foothill.
const REGION = { xMin: 0.03, xMax: 0.97, yMin: 0.04, yMax: 0.70 };
const FIGURE_DOTS_MIN = 5;
const FIGURE_DOTS_MAX = 8;
const DOT_INTERVAL_MS = 440;
const EDGE_GROW_MS = 850;
const STALL_EDGE_MS = 1500;
const HOLD_MS = 4500;
const SETTLE_MS = 2800;
const CHART_CAPACITY = 18;
const PULSE_TAU_SEC = 0.25;
const GLYPH_COOLDOWN_FIGURES = 3; // figures between glyph-shaped ones
const GLYPH_SIZE_FRAC = 0.18;     // fraction of sky width

const GROUND_FADE_START = 0.55;
export function groundFadeAlpha(yFrac) {
  return 1 - clamp01((yFrac - GROUND_FADE_START) / (REGION.yMax - GROUND_FADE_START));
}

// Hop distance as a fraction of the field's diagonal, not a fixed pixel
// range: a fixed 40-110px hop produced a figure whose dots stayed within
// ~150px of each other regardless of screen size -- averaging out to only
// ~12-13% of the sky's width. A tight cluster of dots is exactly what reads
// as "the constellations are a chunk," even though REGION itself already
// spans nearly the whole sky (see above) -- the individual FIGURES were the
// chunk, wherever they landed. Scaling by the diagonal instead roughly
// doubles a figure's average span (~19-20% of width) and keeps that
// proportion consistent across any resolution/aspect ratio, matching how
// every other position in this file is stored as a fraction rather than an
// absolute pixel.
const HOP_DIST_FRAC_MIN = 0.05;
const HOP_DIST_FRAC_MAX = 0.11;

/** Seeded next dot position, a hop scaled to the field's diagonal from
 *  `prev` in a drifting direction, reflected back into the upper-sky region
 *  if it would step outside. `prev` null places the first dot anywhere in
 *  the region. Pure. */
export function nextDotPos(prev, rand, w, h) {
  const xMin = REGION.xMin * w, xMax = REGION.xMax * w;
  const yMin = REGION.yMin * h, yMax = REGION.yMax * h;
  if (!prev) return { x: xMin + rand() * (xMax - xMin), y: yMin + rand() * (yMax - yMin) };
  const diag = Math.hypot(w, h);
  const angle = rand() * Math.PI * 2;
  const dist = HOP_DIST_FRAC_MIN * diag + rand() * (HOP_DIST_FRAC_MAX - HOP_DIST_FRAC_MIN) * diag;
  let x = prev.x + Math.cos(angle) * dist;
  let y = prev.y + Math.sin(angle) * dist;
  if (x < xMin) x = xMin + (xMin - x);
  if (x > xMax) x = xMax - (x - xMax);
  if (y < yMin) y = yMin + (yMin - y);
  if (y > yMax) y = yMax - (y - yMax);
  x = Math.max(xMin, Math.min(xMax, x));
  y = Math.max(yMin, Math.min(yMax, y));
  return { x, y };
}

/** How much of a figure's edges are revealed, 0..1, monotone in nowMs: full
 *  edges already revealed plus the currently-growing edge's own progress
 *  (EDGE_GROW_MS line-grow), normalized by the total edge count. Pure. */
export function edgeRevealFrac(figure, nowMs) {
  if (figure.phase === 'seeding') return 0;
  const totalEdges = Math.max(1, figure.targetCount - 1);
  const partial = clamp01((nowMs - figure.edgeStartMs) / EDGE_GROW_MS);
  return clamp01((figure.edgeRevealedCount + partial) / totalEdges);
}

export class ConstellationWeaver {
  constructor(seed, w, h, durationMs = 0) {
    this.rand = mulberry32((seed ^ 0x5eed) >>> 0 || 1);
    this.w = w;
    this.h = h;
    this.building = null; // the one figure currently being seeded/connected
    this.figures = [];    // freshly completed, still bright
    this.stars = [];      // crystallized, persistent
    this.pulse = 0;
    this._lastNowMs = 0;
    this._pendingGlyph = null;     // glyphId waiting to shape the next figure
    this._glyphCooldown = 0;       // figures remaining before another glyph is allowed
    this._chartLayer = null;
    this._inkedCount = 0;
    this.nextFigureMs = 0;
    this.figureSpacingMs = Math.max(8500, durationMs / CHART_CAPACITY);
  }

  /** Queue a glyph shape for the next constellation figure. Respects a
   *  cooldown so glyph-shaped figures stay rare — at most every 4th figure. */
  hintGlyph(glyphId) {
    if (this._glyphCooldown > 0) return;
    this._pendingGlyph = glyphId;
  }

  onMelody(evt) {
    const nowMs = evt.tMs;
    if (!this.building) {
      if (nowMs < this.nextFigureMs || this.stars.length + this.figures.length >= CHART_CAPACITY) return;
      this.nextFigureMs = nowMs + this.figureSpacingMs;
      const hue = (evt.pitch % 12) * 30;

      // If a glyph hint is pending, use its shape instead of random dots.
      if (this._pendingGlyph) {
        const size = GLYPH_SIZE_FRAC * this.w;
        const xMin = REGION.xMin * this.w, xMax = REGION.xMax * this.w;
        const yMin = REGION.yMin * this.h, yMax = REGION.yMax * this.h;
        const cx = xMin + this.rand() * (xMax - xMin);
        const cy = yMin + this.rand() * 0.55 * (yMax - yMin);
        const dots = placeGlyph(this._pendingGlyph, cx, cy, size, {
          xMin, xMax, yMin, yMax,
        });
        this._pendingGlyph = null;
        if (dots && dots.length >= 3) {
          this._glyphCooldown = GLYPH_COOLDOWN_FIGURES;
          this.building = {
            dots,
            targetCount: dots.length,
            hue,
            phase: 'seeding',
            visibleDots: 1,
            edgeRevealedCount: 0,
            edgeStartMs: nowMs,
          };
          return;
        }
      }

      const targetCount = FIGURE_DOTS_MIN + Math.floor(this.rand() * (FIGURE_DOTS_MAX - FIGURE_DOTS_MIN + 1));
      this.building = {
        dots: [nextDotPos(null, this.rand, this.w, this.h)],
        targetCount,
        hue,
        phase: 'seeding',
        visibleDots: 1,
        edgeRevealedCount: 0,
        edgeStartMs: nowMs,
      };
      return;
    }
    this._advance(nowMs);
  }

  onKick(vel) {
    this.pulse = Math.max(this.pulse, clamp01(vel));
  }

  _advance(nowMs) {
    const fig = this.building;
    const elapsed = nowMs - fig.edgeStartMs;
    if (fig.phase === 'seeding') {
      if (elapsed < DOT_INTERVAL_MS) return;
      if (fig.visibleDots === fig.dots.length) {
        fig.dots.push(nextDotPos(fig.dots.at(-1), this.rand, this.w, this.h));
      }
      fig.visibleDots++;
      fig.edgeStartMs = nowMs;
      if (fig.visibleDots === fig.targetCount) fig.phase = 'connecting';
    } else if (elapsed >= EDGE_GROW_MS) {
      fig.edgeRevealedCount++;
      fig.edgeStartMs = nowMs;
      if (fig.edgeRevealedCount === fig.targetCount - 1) {
        fig.phase = 'holding';
        fig.holdStartMs = nowMs;
        this.figures.push(fig);
        this.building = null;
        if (this._glyphCooldown > 0) this._glyphCooldown--;
      }
    }
  }

  update(nowMs, dtSec) {
    this._lastNowMs = nowMs;
    this.pulse *= Math.exp(-dtSec / PULSE_TAU_SEC);
    if (this.building && nowMs - this.building.edgeStartMs >= STALL_EDGE_MS) this._advance(nowMs);
    while (this.figures.length && nowMs >= this.figures[0].holdStartMs + HOLD_MS + SETTLE_MS) {
      this.stars.push(this.figures.shift());
    }
  }

  draw(ctx, canvas, reducedFlash = false, alphaMul = 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Dots are generated (nextDotPos) in this.w x this.h field space. A
    // camera pull-back or a canvas resize after construction means the
    // ACTUAL canvas handed to draw() is often a different size -- exactly
    // the mismatch StarCatalogue's xFrac/yFrac rescale already solves for
    // the ambient field. Without this, every dot stayed pinned to its
    // original span while the sky around it widened, shrinking every
    // constellation and every crystallized star into a box in one corner
    // of the real frame instead of the region they were actually seeded
    // across.
    const sx = canvas.width / this.w, sy = canvas.height / this.h;

    // The archived ink is the same shape as the wet ink. Crossfade the two
    // treatments at the same coordinates so there is no disappearing frame.
    this._drawArchive(ctx, canvas, alphaMul, reducedFlash, sx, sy);
    for (const fig of this.figures) {
      const settle = clamp01((this._lastNowMs - fig.holdStartMs - HOLD_MS) / SETTLE_MS);
      if (settle > 0) this._drawChartInk(ctx, fig, alphaMul * settle, reducedFlash, sx, sy);
      this._drawFigure(ctx, fig, this._lastNowMs, 1 - settle, reducedFlash, sx, sy);
    }
    if (this.building) this._drawFigure(ctx, this.building, this._lastNowMs, 1, reducedFlash, sx, sy);

    ctx.restore();
  }

  _drawArchive(ctx, canvas, brightness, reducedFlash, sx, sy) {
    if (!this.stars.length) return;
    // The chart itself never moves. Add each finished figure to a single
    // sheet once; even a full sky costs one draw on low-detail playback.
    if (!this._chartLayer && ctx.drawImage && typeof OffscreenCanvas !== 'undefined') {
      const sheet = new OffscreenCanvas(this.w, this.h);
      this._chartLayer = sheet.getContext('2d');
    }
    const layer = this._chartLayer;
    if (!layer) {
      for (const fig of this.stars) this._drawChartInk(ctx, fig, brightness, reducedFlash, sx, sy);
      return;
    }
    while (this._inkedCount < this.stars.length) {
      this._drawChartInk(layer, this.stars[this._inkedCount++], 1, false, 1, 1);
    }
    ctx.save();
    ctx.globalAlpha *= Math.min(reducedFlash ? 0.90 : 1, brightness);
    ctx.drawImage(layer.canvas, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  _drawChartInk(ctx, fig, brightness, reducedFlash, sx, sy) {
    ctx.lineWidth = 1;
    for (let i = 0; i < fig.dots.length; i++) {
      const p = fig.dots[i], q = fig.dots[i + 1];
      const fade = groundFadeAlpha(p.y / this.h);
      if (q) {
        const edgeFade = Math.min(fade, groundFadeAlpha(q.y / this.h));
        ctx.strokeStyle = `hsla(${fig.hue},28%,84%,${capFlashAlpha(0.23 * brightness * edgeFade, reducedFlash)})`;
        ctx.beginPath();
        ctx.moveTo(p.x * sx, p.y * sy);
        ctx.lineTo(q.x * sx, q.y * sy);
        ctx.stroke();
      }
      ctx.fillStyle = `hsla(${fig.hue},32%,90%,${capFlashAlpha(0.43 * brightness * fade, reducedFlash)})`;
      ctx.beginPath();
      ctx.arc(p.x * sx, p.y * sy, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawFigure(ctx, fig, nowMs, lifeAlpha, reducedFlash, sx = 1, sy = 1) {
    const pulseBoost = 1 + 1.2 * this.pulse;
    const frac = edgeRevealFrac(fig, nowMs);
    const edgeCount = fig.dots.length - 1;
    if (edgeCount > 0) {
      const revealedEdges = frac * edgeCount;
      for (let i = 0; i < edgeCount; i++) {
        const edgeAlpha = clamp01(revealedEdges - i);
        if (edgeAlpha <= 0) break;
        const a = fig.dots[i], b = fig.dots[i + 1];
        const ax = a.x * sx, ay = a.y * sy, bx = b.x * sx, by = b.y * sy;
        const x = ax + (bx - ax) * edgeAlpha, y = ay + (by - ay) * edgeAlpha;
        const fade = groundFadeAlpha(Math.max(a.y, b.y) / this.h);
        for (const [lw, base] of [[3, 0.08], [1, 0.30]]) {
          ctx.strokeStyle = `hsla(${fig.hue}, 60%, 82%, ${capFlashAlpha(base * lifeAlpha * pulseBoost * fade, reducedFlash)})`;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      }
    }
    for (let i = 0; i < fig.visibleDots; i++) {
      const d = fig.dots[i];
      const dx = d.x * sx, dy = d.y * sy;
      const fade = groundFadeAlpha(d.y / this.h);
      ctx.fillStyle = `hsla(${fig.hue}, 70%, 88%, ${capFlashAlpha(0.5 * lifeAlpha * pulseBoost * fade, reducedFlash)})`;
      ctx.beginPath();
      ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `hsla(${fig.hue}, 40%, 90%, ${capFlashAlpha(0.12 * lifeAlpha * fade, reducedFlash)})`;
      ctx.beginPath();
      ctx.arc(dx, dy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
