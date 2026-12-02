import { clamp01 } from '../utils/math.js';

/** Keep the terrain anchored to Songprint's key-relative composition, so an
 * alternate recording or a small codec difference leaves a familiar skyline.
 * The continuous controls shape the land. The integer seeds tile decoration.
 */
export function songprintTerrainProfile(descriptor) {
  if (!descriptor) return null;
  const { slices, chroma, keyAngle, keyStrength, lastFraction = 1 } = descriptor;
  if (!Number.isInteger(slices) || slices < 1 || chroma?.length !== slices * 12 || !Number.isFinite(keyAngle)) {
    return null;
  }

  const lastWeight = clamp01(lastFraction);
  const totalWeight = slices - 1 + lastWeight;
  if (totalWeight <= 0) return null;
  const axes = Array.from({ length: 12 }, (_, pc) => {
    const angle = Math.PI * ((7 * pc) % 12) / 6 - keyAngle;
    return { x: Math.cos(2 * angle), y: Math.sin(2 * angle), third: Math.sin(3 * angle) };
  });

  let power = 0, secondX = 0, secondY = 0, thirdY = 0, trend = 0, concentration = 0;
  let motion = 0, previousMagnitude = 0;
  for (let slice = 0; slice < slices; slice++) {
    const row = slice * 12;
    const weight = slice === slices - 1 ? lastWeight : 1;
    const position = 2 * (slice + weight / 2) / totalWeight - 1;
    let x = 0, y = 0, third = 0, magnitude = 0, change = 0;
    for (let pc = 0; pc < 12; pc++) {
      const value = chroma[row + pc];
      if (!Number.isFinite(value)) return null;
      x += value * axes[pc].x;
      y += value * axes[pc].y;
      third += value * axes[pc].third;
      magnitude += Math.abs(value);
      if (slice > 0) change += Math.abs(value - chroma[row - 12 + pc]);
    }
    const scale = weight / Math.max(1e-9, magnitude);
    power += weight * magnitude;
    secondX += scale * x;
    secondY += scale * y;
    thirdY += scale * third;
    trend += scale * y * position;
    concentration += scale * Math.hypot(x, y);
    motion += weight * change / Math.max(1e-9, magnitude + previousMagnitude);
    previousMagnitude = magnitude;
  }
  if (power <= 1e-9) return null;

  // Weak tonal centers carry less reliable direction. Magnitude and chord
  // movement still shape the land even when that orientation is uncertain.
  const direction = Number.isFinite(keyStrength) ? clamp01(keyStrength * 5) : 1;
  const oriented = direction / totalWeight;
  const phase = 0.5 + 0.45 * Math.tanh(oriented * (1.8 * secondY + 2.1 * trend + 0.7 * thirdY));
  const silhouette = Math.tanh(oriented * (1.6 * secondX + 1.1 * thirdY));
  const relief = clamp01((0.6 * concentration + 0.4 * Math.hypot(secondX, secondY)) / totalWeight);
  const cadence = clamp01(motion / Math.max(1, totalWeight - 1));

  // Pack quantized measurements directly. An integer hash of the descriptor
  // would turn a tiny input change into an unrelated sequence of tiles.
  const [offsetBin, shapeBin, reliefBin, cadenceBin] = [phase, (silhouette + 1) / 2, relief, cadence]
    .map(value => Math.round(value * 126));
  const seed = (((offsetBin * 128 + shapeBin) * 128 + reliefBin) * 128 + cadenceBin) * 2 + Number(shapeBin >= 63);
  return { seed, phase, silhouette, relief, cadence };
}
