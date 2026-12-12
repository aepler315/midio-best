// A few ensemble gestures get an explicit run-up and landing. Pick their
// endpoints from real attacks once, before playback, so a seek, a dropped
// display frame or a different frame budget can't move a crossing.
import { clamp01, hashSeed, mulberry32, smoothstep } from '../utils/math.js';
import { Role } from '../core/NoteEvent.js';

const RUN_UP = 1250; // leave room for an ordinary jump to finish
const RECOVERY = 230;

function firstAt(events, ms) {
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if (events[m].tMs < ms) lo = m + 1;
    else hi = m;
  }
  return lo;
}

// Prefer an articulated note near the intended time over a weak subdivision.
function pick(events, from, to, target) {
  let best = null, bestScore = -Infinity;
  for (let i = firstAt(events, from); i < events.length && events[i].tMs <= to; i++) {
    const n = events[i];
    const score = n.vel + (n.kick ? 0.08 : 0) - Math.abs(n.tMs - target) / (to - from);
    if (score > bestScore) { bestScore = score; best = n; }
  }
  return best;
}

function arc(events, start, height) {
  if (!start) return null;
  const tMs = start.tMs;
  const end = pick(events, tMs + 850, tMs + 1350, tMs + 1060);
  if (!end) return null;
  return { tMs, endMs: end.tMs, height, vel: Math.max(0.8, start.vel) };
}

function envelope(t, start, end) {
  return smoothstep(start - RUN_UP, start, t) * (1 - smoothstep(end, end + RECOVERY, t));
}

export class PerformanceScore {
  constructor({ timeline, leadFilter, sections, climaxMs, durationMs, seed }) {
    this.leads = timeline.filter(leadFilter);
    this.attacks = timeline.filter(n => (n.role === Role.RHYTHM && n.kick) || leadFilter(n));
    this.scenes = [];
    const visits = new Map();
    this.sections = sections.map(section => {
      const key = section.kind === 'chorus' ? 'chorus' : section.label;
      const reprise = visits.get(key) || 0;
      visits.set(key, reprise + 1);
      return { tMs: section.startMs, endMs: section.endMs, reprise };
    });
    // The song-wide apex and returning choruses get a shared lift. Everyone
    // lands on the same attack, with different takeoffs and trajectories.
    const add = (out, back = null) => {
      if (!out) return;
      const tMs = out.tMs - RUN_UP, endMs = (back || out).endMs + RECOVERY;
      if (tMs < 0 || endMs > durationMs ||
          this.scenes.some(s => tMs < s.endMs + 3200 && endMs > s.tMs - 3200)) return;
      this.scenes.push({ tMs, endMs, out, back });
    };
    const unison = (ms, height) => {
      const start = pick(this.attacks, ms - 1900, ms + 250, ms - 1060);
      add(arc(this.attacks, start, height));
    };
    unison(climaxMs, 310);
    sections.forEach((s, i) => {
      const visit = this.sections[i].reprise;
      if (visit && (s.kind === 'chorus' || s.relEnergy01 > 0.7)) {
        unison(s.startMs, 235 + 25 * Math.min(visit, 3));
      }
    });
    // A double vault needs four separate musical marks. Leave the runners
    // in their normal lanes when a sparse recording can't supply all four.
    const random = mulberry32(hashSeed(seed + ':vaults'));
    for (let ms = 6500 + random() * 3900; ms < durationMs; ms += 20000 + random() * 11000) {
      const out = arc(this.attacks, pick(this.attacks, ms, ms + 3800, ms + 1200), 274);
      if (!out) continue;
      const t = out.endMs;
      const back = arc(this.attacks, pick(this.attacks, t + 450, t + 1650, t + 960), 250);
      if (back) add(out, back);
    }
    this.scenes.sort((a, b) => a.tMs - b.tMs);
  }

  // Absolute clock read. Only the solo notes consumed in Simulation have a
  // cursor. All values are bounded and blend in/out before lane changes.
  at(ms) {
    const section = this.sections[firstAt(this.sections, ms + 0.001) - 1];
    const reprise = section?.reprise || 0;
    const scene = this.scenes[firstAt(this.scenes, ms + 0.001) - 1];
    if (!scene || ms > scene.endMs) return { reprise, climax: 0, reach: 0 };
    const { out, back } = scene;
    const jump = back && ms >= back.tMs ? back : out;
    const phase = clamp01((ms - jump.tMs) / (jump.endMs - jump.tMs));
    const reach = envelope(ms, out.tMs, (back || out).endMs);
    const lift = Math.sin(Math.PI * phase);
    return {
      reprise, reach, jump: ms >= jump.tMs && ms < jump.endMs ? jump : null,
      reserved: true, climax: back ? 0 : lift,
      // Pass through xRel=0 only in the wide, flat part of the apex.
      exchange: back ? smoothstep(out.tMs, out.endMs, ms) - smoothstep(back.tMs, back.endMs, ms) : null,
      clearance: back ? smoothstep(0, 0.72, lift) : 0,
    };
  }

  leadCursorAt(ms) { return firstAt(this.leads, ms); }

  // A melodic leap can land on another melody even without a drum track.
  landingAfter(ms, beatMs) {
    return pick(this.attacks, ms + 360, ms + 1100, ms + beatMs)?.tMs;
  }
}
