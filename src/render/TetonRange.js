// Each depth has its own scale and geometry. The central panorama stays
// in view throughout a song while the wooded spur can pass the camera.
import { clamp01 } from '../utils/math.js';
import { farShoreHeight01, FAR_SHORE_TILE_PX } from '../world/FarShore.js';
import { danceOffset, DANCE_LAYERS } from '../world/MountainChoreo.js';

const plates = new Map();
const moonlit = new WeakMap();
function loadPlate(filename) {
  if (!plates.has(filename)) {
    const image = new Image();
    image.decoding = 'async';
    image.src = new URL('./terrain/' + filename, import.meta.url).href;
    plates.set(filename, image);
  }
}

export function tetonMassifForSong(seed) {
  return (seed & 1) === 1 ? 'teton-north.webp' : 'teton-massif.webp';
}

export function getTetonMassif(seed) {
  const image = plates.get(tetonMassifForSong(seed));
  return image?.complete && image.naturalWidth ? image : null;
}

export function preloadTetonRange(seed) {
  if (typeof Image === 'undefined') return;
  loadPlate(tetonMassifForSong(seed));
  loadPlate('lodgepole-foothills.webp');
}

export function tetonLayout({ width, height }, groundY, worldX, swell = 0) {
  // Both plates are 2172 × 724. Only the top 5.4% of the massif and
  // 50% of the foothills is empty sky above the highest crown.
  const mountainW = Math.max(width * 1.18, height * 2.06);
  const mountainH = mountainW / 3;
  const margin = mountainW - width;
  const travel = worldX * 0.055 / Math.max(1, margin);
  const pan = 0.49 + 0.48 * travel / (1 + Math.abs(travel));
  const treeW = Math.max(width * 1.42, height * 2.48);
  const treeH = treeW / 3;
  return {
    mountainX: -margin * pan,
    mountainY: height * 0.37 - mountainH * 0.054 - clamp01(swell) * height * 0.003,
    mountainW, mountainH,
    treeW, treeH, treeY: groundY - height * 0.26 - treeH * 0.5,
    treeScroll: worldX * 0.14,
    lakeY: groundY - height * 0.224,
  };
}

export function drawAlpineDivide(ctx, canvas, { scroll, recipe, time, groove, kick, night }) {
  const { width, height } = canvas;
  const sky = ctx.createLinearGradient(0, height * 0.39, 0, height * 0.76);
  sky.addColorStop(0, 'rgba(125,154,178,0)');
  sky.addColorStop(0.65, `rgba(125,154,178,${0.21 - night * 0.07})`);
  sky.addColorStop(1, 'rgba(125,154,178,0)');
  ctx.fillStyle = sky;
  ctx.fillRect(0, height * 0.39, width, height * 0.37);

  const air = ctx.createLinearGradient(0, height * 0.51, 0, height * 0.81);
  air.addColorStop(0, 'rgba(76,96,117,0.54)');
  air.addColorStop(1, '#34485a');
  ctx.fillStyle = air;
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x < width + 16; x += 16) {
    const distance = x + scroll;
    const u = distance / FAR_SHORE_TILE_PX;
    const relief = farShoreHeight01(recipe, u);
    const ledge = Math.abs(Math.sin(u * 33 + recipe.grainPhase))
      + 0.36 * Math.abs(Math.sin(u * 79 - recipe.grainPhase));
    const wave = danceOffset(distance, time, groove, kick, DANCE_LAYERS.L2) * 0.16;
    ctx.lineTo(x, height * (0.67 - 0.026 * relief - 0.009 * ledge) + wave);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();
}

function moonlitPlate(image) {
  if (!moonlit.has(image)) {
    const shade = document.createElement('canvas');
    shade.width = image.naturalWidth;
    shade.height = image.naturalHeight;
    const paint = shade.getContext('2d');
    paint.drawImage(image, 0, 0);
    paint.globalCompositeOperation = 'source-atop';
    paint.fillStyle = 'rgba(8,23,43,0.70)';
    paint.fillRect(0, 0, shade.width, shade.height);
    moonlit.set(image, shade);
  }
  return moonlit.get(image);
}

export function drawTetonMassif(ctx, layout, seed, night) {
  const massif = getTetonMassif(seed);
  if (!massif) return;
  ctx.drawImage(massif, layout.mountainX, layout.mountainY, layout.mountainW, layout.mountainH);
  ctx.save();
  ctx.globalAlpha *= 0.25 + 0.72 * clamp01(night);
  ctx.drawImage(moonlitPlate(massif), layout.mountainX, layout.mountainY, layout.mountainW, layout.mountainH);
  ctx.restore();
}

export function clipAlpineLake(ctx, canvas, layout) {
  const { width, height } = canvas;
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width + 12; x += 12) {
    const u = (x - layout.mountainX) / layout.mountainW;
    const bank = 0.014 + 0.009 * Math.sin(u * 17.3) + 0.004 * Math.sin(u * 43.7 + 2.1) + 0.002 * Math.sin(u * 97);
    ctx.lineTo(x, layout.lakeY + height * bank);
  }
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.clip();
}

export function drawLakeReflection(ctx, layout, seed, night) {
  const massif = getTetonMassif(seed);
  if (!massif) return;
  // The reflected rock belongs to the same bank as the panorama. A
  // foreshortened reflection breaks the colour into bays and promontories.
  const plane = layout.lakeY + layout.mountainH * 0.012;
  ctx.save();
  ctx.translate(0, plane * 1.36);
  ctx.scale(1, -0.36);
  ctx.globalAlpha *= 0.24 + 0.08 * clamp01(night);
  ctx.drawImage(moonlitPlate(massif), layout.mountainX, layout.mountainY, layout.mountainW, layout.mountainH);
  ctx.restore();
}

export function drawLodgepoleSpur(ctx, width, layout, night = 0) {
  const foothills = plates.get('lodgepole-foothills.webp');
  if (!foothills?.complete || !foothills.naturalWidth) return;
  const { treeW, treeH, treeY, treeScroll } = layout;
  const first = Math.floor(treeScroll / treeW);
  for (let i = first; i * treeW - treeScroll < width; i++) {
    const x = i * treeW - treeScroll;
    ctx.save();
    if (Math.abs(i % 2) === 1) {
      ctx.translate(x + treeW, treeY);
      ctx.scale(-1, 1);
    } else {
      ctx.translate(x, treeY);
    }
    ctx.drawImage(foothills, 0, 0, treeW + 0.5, treeH);
    if (night > 0.02) {
      ctx.globalAlpha *= 0.58 * night;
      ctx.drawImage(moonlitPlate(foothills), 0, 0, treeW + 0.5, treeH);
    }
    ctx.restore();
  }
}
