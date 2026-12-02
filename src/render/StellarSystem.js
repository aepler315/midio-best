// Shared by the loader and live worlds. The galaxy is optically distant,
// while moons pass both behind and in front of the much nearer ring system.
const images = new Map();
function imageFor(name) {
  if (typeof Image === 'undefined') return null;
  let image = images.get(name);
  if (!image) {
    image = new Image();
    image.decoding = 'async';
    image.src = new URL('./sky/' + name + '.webp', import.meta.url).href;
    images.set(name, image);
  }
  return image.complete && image.naturalWidth > 0 ? image : null;
}

export function drawGalacticPlane(ctx, width, height, alpha) {
  const image = imageFor('galactic-plane');
  if (!image) return false;
  // The plate fades to transparent toward its horizon, so atmospheric
  // colour and alpenglow in the lowest part of the sky survive exposure.
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(image, 0, 0, width, height);
  ctx.restore();
  return true;
}

// These radii and periods share a Keplerian clock. The two different
// inclinations occasionally separate the moons on the projected ring plane.
const satellites = [
  { orbit: 2.48, radius: 0.068, inclination: 0.23, phase: 0.72, lit: '#d6c8ad' },
  { orbit: 3.36, radius: 0.095, inclination: 0.33, phase: 3.52, lit: '#b3bbc1' },
];
const tilt = -0.27;
const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);

function drawSatellite(ctx, cx, cy, radius, seconds, satellite, foreground) {
  const angle = satellite.phase + seconds * 0.11 / satellite.orbit ** 1.5;
  const depth = Math.sin(angle);
  if ((depth > 0) !== foreground) return;
  const major = radius * satellite.orbit * Math.cos(angle);
  const minor = radius * satellite.orbit * satellite.inclination * depth;
  const x = cx + major * cosTilt - minor * sinTilt;
  const y = cy + major * sinTilt + minor * cosTilt;
  const r = radius * satellite.radius;
  const shade = ctx.createRadialGradient(x - r * 0.51, y - r * 0.45, 0, x, y, r);
  shade.addColorStop(0, satellite.lit);
  shade.addColorStop(0.56, satellite.lit);
  shade.addColorStop(0.84, '#33373c');
  shade.addColorStop(1, '#111721');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function drawRingSystem(ctx, cx, cy, radius, seconds, alpha = 1) {
  const giant = imageFor('ringed-giant');
  if (!giant || radius <= 0 || alpha <= 0) return false;
  ctx.save();
  ctx.globalAlpha *= alpha;
  for (const moon of satellites) drawSatellite(ctx, cx, cy, radius, seconds, moon, false);
  const width = radius * 4.02;
  const height = width * giant.naturalHeight / giant.naturalWidth;
  const x = cx - width / 2;
  const y = cy - height / 2;
  ctx.save();
  ctx.globalAlpha = 1;
  // The backing fits just inside the globe in the cropped plate. The
  // ring gaps keep their authored alpha and the far satellites pass behind.
  ctx.fillStyle = '#1c1a1a';
  ctx.beginPath();
  ctx.ellipse(x + width * 0.488, y + height * 0.504, width * 0.242, height * 0.478, 0, 0, Math.PI * 2);
  ctx.fill();
  const exposure = 0.58 + 0.31 * Math.min(1, alpha);
  ctx.filter = `brightness(${exposure}) saturate(0.84)`;
  ctx.drawImage(giant, x, y, width, height);
  ctx.restore();
  for (const moon of satellites) drawSatellite(ctx, cx, cy, radius, seconds, moon, true);
  ctx.restore();
  return true;
}

// Multiply the albedo into the already-lit face. The caller clips the
// current path when a song supplies a faceted surface or a lunar phase.
export function drawSurfaceTexture(ctx, kind, cx, cy, radius, strength) {
  const image = imageFor(kind === 'moon' ? 'lunar-surface' : 'photosphere');
  if (!image) return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha *= strength;
  ctx.drawImage(image, cx - radius, cy - radius, radius * 2, radius * 2);
  ctx.restore();
}
