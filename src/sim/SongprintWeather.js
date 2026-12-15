import { clamp, clamp01, lerp, smoothstep } from '../utils/math.js';
import { sampleStageLights } from '../audio/songprint/stageLights.js';

const SEASONS = [
  ['winter', 177, 214, 238],
  ['spring', 186, 223, 178],
  ['summer', 255, 213, 151],
  ['autumn', 233, 163, 124],
];

/** Translate the Songprint descriptor's one-second slices into weather. The
 *  harmonic axes use the same key-relative circle of fifths as the print.
 *  The recording's tilt, scoop and relative loudness modulate that structure.
 */
export function createSongprintWeather(descriptor) {
  if (!descriptor) return null;
  const { slices, sliceSeconds, chroma, tone, durationSeconds, startSeconds = 0, keyAngle, stage } = descriptor;
  if (!Number.isInteger(slices) || slices < 1 || !Number.isFinite(sliceSeconds) || sliceSeconds <= 0
      || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isFinite(keyAngle)
      || chroma?.length !== slices * 12 || tone?.length !== slices * 3) return null;

  const angles = Array.from({ length: 12 }, (_, pc) => Math.PI * ((7 * pc) % 12) / 6 - keyAngle);
  const features = Array.from({ length: slices }, (_, i) => {
    const row = i * 12;
    let fifthsX = 0, fifthsY = 0, secondX = 0, secondY = 0, magnitude = 0, motion = 0;
    for (let pc = 0; pc < 12; pc++) {
      const value = chroma[row + pc];
      const angle = angles[pc];
      fifthsX += value * Math.cos(angle);
      fifthsY += value * Math.sin(angle);
      secondX += value * Math.cos(2 * angle);
      secondY += value * Math.sin(2 * angle);
      magnitude += Math.abs(value);
      if (i > 0) motion += Math.abs(value - chroma[row - 12 + pc]);
    }
    const scale = 1 / Math.max(3, magnitude);
    // Use the fixed Songprint tone calibration to keep this mapping comparable across recordings.
    const brightness = Math.tanh((2.9 - tone[i * 3]) / 5);
    const scoop = Math.tanh((tone[i * 3 + 1] + 1.7) / 5);
    const level = tone[i * 3 + 2];
    const loudness = smoothstep(-7, 5, level);
    const rise = i ? smoothstep(0.8, 5.5, level - tone[i * 3 - 1]) : 0;
    const change = smoothstep(0.13, 0.8, motion / 12);
    const warmth = Math.tanh(4.3 * fifthsY * scale + 0.75 * secondY * scale + 0.52 * brightness);
    const lift = 1.8 * secondY * scale + 0.35 * brightness + 0.18 * scoop;
    const dark = clamp01(0.5 - 0.36 * brightness - 0.14 * warmth);
    const moisture = clamp01(0.13 + 0.30 * dark + 0.14 * loudness + 0.12 * change + 0.10 * scoop);
    const pressure = 0.58 * loudness + 0.24 * Math.max(rise, 0.8 * change) + 0.21 * dark;
    const storm = smoothstep(0.51, 0.87, pressure);
    const active = smoothstep(-28, -7, level);
    const wind = Math.tanh(4.8 * fifthsY * scale + 0.9 * scoop + 0.28 * rise)
      * clamp01(0.19 + 0.32 * change + 0.34 * storm + 0.17 * loudness) * active;
    return {
      warmth, lift, moisture, storm: storm * active, wind, active,
      stereoPan: clamp(stage?.pan?.[i] || 0, -1, 1) * active,
      stereoSpread: clamp01(stage?.spread?.[i] || 0) * active,
      spectralBurst: clamp01(stage?.burst?.[i] || 0) * active,
      moonX: Math.tanh((3.8 * fifthsY + 1.4 * secondY) * scale),
      moonY: Math.tanh((1.7 * fifthsX - 2.6 * secondX) * scale),
    };
  });

  // Smooth climate across a phrase, while storm fronts and moon motion can
  // still track the shorter changes already resolved by Songprint's analysis.
  const frames = features.map((feature, index) => {
    let warmth = 0, lift = 0, moisture = 0, total = 0;
    for (let i = Math.max(0, index - 4); i <= Math.min(slices - 1, index + 4); i++) {
      const weight = (5 - Math.abs(index - i)) * features[i].active;
      warmth += features[i].warmth * weight;
      lift += features[i].lift * weight;
      moisture += features[i].moisture * weight;
      total += weight;
    }
    const norm = 1 / Math.max(1, total);
    warmth *= norm;
    lift *= norm;
    moisture *= norm;
    const winter = smoothstep(0.05, 0.58, -warmth);
    const summer = smoothstep(0.05, 0.58, warmth);
    const spring = (1 - winter - summer) * smoothstep(-0.37, 0.37, lift);
    const seasonWeights = [winter, spring, summer, 1 - winter - spring - summer];
    const seasonIndex = seasonWeights.indexOf(Math.max(...seasonWeights));
    const storm = feature.storm;
    const wet = smoothstep(0.34, 0.72, moisture + 0.33 * storm);
    let kind = 'sunshine';
    let intensity = 0.25 * summer;
    if (wet > 0.23) {
      kind = seasonIndex === 0 ? 'snow' : 'rain';
      intensity = wet;
    } else if (seasonIndex === 1) {
      kind = 'petals';
      intensity = 0.26 + 0.4 * spring;
    } else if (Math.abs(feature.wind) > 0.33) {
      kind = 'wind';
      intensity = Math.abs(feature.wind);
    } else if (seasonIndex === 3) {
      kind = 'fog';
      intensity = 0.65 * moisture;
    }
    return {
      kind, intensity: intensity * feature.active, seasonWeights,
      cloud: smoothstep(0.25, 0.77, moisture + 0.29 * storm) * feature.active,
      storm, wind: feature.wind,
      stereoPan: feature.stereoPan, stereoSpread: feature.stereoSpread, spectralBurst: feature.spectralBurst,
      moonX: feature.moonX * feature.active, moonY: feature.moonY * feature.active,
    };
  });

  // This integral gives the same cloud position when rewinding and seeking.
  let windTravel = frames[0].wind * sliceSeconds * 0.5;
  for (let i = 0; i < frames.length; i++) {
    if (i > 0) windTravel += (frames[i - 1].wind + frames[i].wind) * sliceSeconds * 0.5;
    frames[i].windTravel = windTravel;
  }
  return {
    frames, sliceSeconds, durationSeconds, lights: descriptor.lights,
    startSeconds: Number.isFinite(startSeconds) ? Math.max(0, startSeconds) : 0,
  };
}

export function sampleSongprintWeather(timeline, songSec, gain, out) {
  const { frames, sliceSeconds, durationSeconds, startSeconds } = timeline;
  const localSec = songSec - startSeconds;
  const position = localSec / sliceSeconds - 0.5;
  const left = clamp(Math.floor(position), 0, frames.length - 1);
  const right = Math.min(left + 1, frames.length - 1);
  const a = frames[left], b = frames[right];
  const fraction = clamp01(position - left);
  const blend = smoothstep(0, 1, fraction);
  const edge = Math.min(smoothstep(0, 0.6, localSec), smoothstep(0, 0.8, durationSeconds - localSec));
  const active = edge * gain;

  const from = fraction < 0.5;
  out.kind = from ? a.kind : b.kind;
  if (a.kind === b.kind) {
    out.intensity = lerp(a.intensity, b.intensity, blend) * active;
  } else {
    const intensity = from ? a.intensity : b.intensity;
    out.intensity = intensity * smoothstep(0, 1, Math.abs(2 * fraction - 1)) * active;
  }
  out.cloud01 = lerp(a.cloud, b.cloud, blend) * active;
  out.storm01 = lerp(a.storm, b.storm, blend) * active;
  out.severity = clamp01(0.25 * out.intensity + 0.75 * out.storm01);
  out.windX = lerp(a.wind, b.wind, blend) * active;
  const windTime = clamp(localSec, 0, durationSeconds);
  const leftCenter = (left + 0.5) * sliceSeconds;
  // The integral of smoothstep(u) from 0 to u is u³(1 - u/2).
  out.windTravel = a.windTravel + a.wind * (windTime - leftCenter)
    + (b.wind - a.wind) * sliceSeconds * fraction ** 3 * (1 - fraction / 2);
  out.moonX = lerp(a.moonX, b.moonX, blend) * active;
  out.moonY = lerp(a.moonY, b.moonY, blend) * active;
  out.stereoPan = active ? lerp(a.stereoPan, b.stereoPan, blend) * active : 0;
  out.stereoSpread = lerp(a.stereoSpread, b.stereoSpread, blend) * active;
  out.spectralBurst = lerp(a.spectralBurst, b.spectralBurst, blend) * active;
  out.stageLights = sampleStageLights(timeline.lights, localSec, active);
  out.seasonStrength01 = active;
  let best = -1, r = 0, g = 0, blue = 0;
  for (let i = 0; i < SEASONS.length; i++) {
    const weight = lerp(a.seasonWeights[i], b.seasonWeights[i], blend);
    const [season, sr, sg, sb] = SEASONS[i];
    if (weight > best) {
      best = weight;
      out.season = season;
    }
    r += sr * weight;
    g += sg * weight;
    blue += sb * weight;
  }
  out.seasonColorRgb = `${Math.round(r)},${Math.round(g)},${Math.round(blue)}`;
}
