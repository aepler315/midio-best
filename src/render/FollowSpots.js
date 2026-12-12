import { clamp01 } from '../utils/math.js';
import { broshiSurfaceHue, midasusSurfaceHue, MIDIO_IDENTITY_HUE } from './ColorLaw.js';

// A foreground continuation of LightRig, drawn behind the performers. A
// falling cone terminates at the live foot or flight position. The facets
// and rim go on last, so the light never burns a hole in the wireframe.
export function drawFollowSpots(ctx, sim, pose) {
  const source = sim.biomes?.celestialAnchor;
  if (!source || !sim.performer || !sim.broshi || !sim.midasus) return;
  const { performer, midasus, broshi } = sim;
  const heat = clamp01(sim.hype?.surge ?? 0);
  const snap = clamp01(sim.biomes.lightRig?.snap ?? 0);
  const gain = clamp01(source.alpha) * (sim.reducedFlash ? 0.25 : 1);
  const cast = [
    [pose.midioDrawX, pose.midioY - 40, sim.midio.groundY, MIDIO_IDENTITY_HUE, performer.leadStrength],
    [broshi.renderX, broshi.groundY - broshi.hopY - 25, broshi.groundY, broshiSurfaceHue(broshi.hue), broshi.beatFlash],
    [midasus.p.x, midasus.p.y, null, midasusSurfaceHue(midasus.hue), (midasus.pulse - 1) * 1.8],
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const [x, y, ground, hue, accent] of cast) {
    if (y <= source.y + 45) continue;
    const power = gain * clamp01(0.19 + 0.57 * (accent || 0) + 0.32 * heat + 0.55 * snap);
    if (power < 0.035) continue;
    const end = ground ?? y + 40;
    const width = ground == null ? 45 : 72;
    const grad = ctx.createLinearGradient(source.x, source.y, x, end);
    grad.addColorStop(0, 'hsla(' + hue + ',100%,88%,0.02)');
    grad.addColorStop(0.63, 'hsla(' + hue + ',97%,77%,0.21)');
    grad.addColorStop(1, 'hsla(' + hue + ',98%,69%,0.04)');
    ctx.globalAlpha = power;
    ctx.fillStyle = grad;
    for (const span of [width, width * 0.21]) {
      ctx.beginPath();
      ctx.moveTo(source.x, source.y);
      ctx.lineTo(x - span, end);
      ctx.lineTo(x + span, end);
      ctx.closePath();
      ctx.fill();
    }
    if (ground == null) continue;
    // Short, broken specular streaks on the moving plane, aligned with
    // the foot even on a curved slope. Keep the landing ring above them.
    const reflection = ctx.createLinearGradient(x, ground, x, ground + 48);
    reflection.addColorStop(0, 'hsla(' + hue + ',95%,76%,0.65)');
    reflection.addColorStop(1, 'hsla(' + hue + ',94%,54%,0)');
    ctx.fillStyle = reflection;
    for (let i = 0; i < 9; i++) {
      const dx = Math.cos(0.004 * sim.timeMs + 2.4 * i);
      const w = (1 + dx * 0.24) * (width - 5 * i);
      ctx.fillRect(x - w * 0.5 + dx * i, ground + 4 + i * 5, w, 2);
    }
  }
  ctx.restore();
}
