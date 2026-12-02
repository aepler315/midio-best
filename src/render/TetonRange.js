// The alpine photo plates scroll at different speeds to give the valley depth.
import { clamp01 } from '../utils/math.js';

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
  return readyPlate(tetonMassifForSong(seed));
}

function readyPlate(filename) {
  const image = plates.get(filename);
  return image?.complete && image.naturalWidth ? image : null;
}

export function preloadTetonRange(seed) {
  if (typeof Image === 'undefined') return;
  loadPlate(tetonMassifForSong(seed));
  loadPlate('teton-midrange.webp');
  loadPlate('lodgepole-foothills.webp');
  loadPlate('teton-ground.webp');
}

export function tetonLayout({ width, height }, groundY, worldX, swell = 0) {
  // The massif and foothills plates have different amounts of empty sky
  // above their crowns, so each depth needs its own vertical anchor.
  const mountainW = Math.max(width * 1.18, height * 2.06);
  const mountainH = mountainW / 3;
  const margin = mountainW - width;
  const travel = worldX * 0.055 / Math.max(1, margin);
  const pan = 0.49 + 0.48 * travel / (1 + Math.abs(travel));
  const treeW = Math.max(width * 1.42, height * 2.48);
  const treeH = treeW / 3;
  const lakeY = groundY - height * 0.224;
  const midW = Math.max(width * 1.24, height * 2.05);
  const midH = midW / 3;
  const midMargin = midW - width;
  const midTravel = worldX * 0.09 / Math.max(1, midMargin);
  const midPan = 0.49 + 0.48 * midTravel / (1 + Math.abs(midTravel));
  return {
    mountainX: -margin * pan,
    mountainY: height * 0.37 - mountainH * 0.054 - clamp01(swell) * height * 0.003,
    mountainW, mountainH,
    midX: -midMargin * midPan,
    midW, midH, midY: lakeY - midH * 0.70,
    treeW, treeH, treeY: groundY - height * 0.26 - treeH * 0.5,
    treeScroll: worldX * 0.14,
    lakeY,
  };
}

export function drawTetonMidrange(ctx, layout, night) {
  const range = readyPlate('teton-midrange.webp');
  if (!range) return;
  const { midX, midY, midW, midH } = layout;
  ctx.drawImage(range, midX, midY, midW, midH);
  ctx.save();
  ctx.globalAlpha *= 0.12 + 0.52 * clamp01(night);
  ctx.drawImage(moonlitPlate(range), midX, midY, midW, midH);
  ctx.restore();
}

export function drawTetonGround(ctx, canvas, scroll, top, night, path = null) {
  const ground = readyPlate('teton-ground.webp');
  if (!ground || top >= canvas.height) return false;
  const height = Math.max(canvas.height - top, canvas.height * 0.25);
  const width = height * ground.naturalWidth / ground.naturalHeight;
  ctx.save();
  if (path) ctx.clip(path);
  drawMirroredPlate(ctx, canvas.width, ground, scroll, top, width, height, 0.42 * clamp01(night));
  ctx.restore();
  return true;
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
  const foothills = readyPlate('lodgepole-foothills.webp');
  if (!foothills) return;
  const { treeW, treeH, treeY, treeScroll } = layout;
  drawMirroredPlate(ctx, width, foothills, treeScroll, treeY, treeW, treeH, 0.58 * clamp01(night));
}

function drawMirroredPlate(ctx, width, plate, scroll, y, tileW, tileH, shade) {
  const first = Math.floor(scroll / tileW);
  for (let i = first; i * tileW - scroll < width; i++) {
    const x = i * tileW - scroll;
    ctx.save();
    if (Math.abs(i % 2) === 1) {
      ctx.translate(x + tileW, y);
      ctx.scale(-1, 1);
    } else {
      ctx.translate(x, y);
    }
    ctx.drawImage(plate, 0, 0, tileW + 0.5, tileH);
    if (shade > 0.012) {
      ctx.globalAlpha *= shade;
      ctx.drawImage(moonlitPlate(plate), 0, 0, tileW + 0.5, tileH);
    }
    ctx.restore();
  }
}
