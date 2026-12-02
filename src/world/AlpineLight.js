import { hexToOklab, oklchToHex } from './dna/OklchColor.js';

// Blue-hour rock and air have different colors even under the same light.
// Keep part of the source's lightness and tint so weather, world, and song
// changes remain visible. This runs once when a profile enters a scene.
function grade(hex, reference, tint = 0.24) {
  const [l, a, b] = hexToOklab(hex);
  const [refL, refA, refB] = hexToOklab(reference);
  const u = refA + (a - refA) * tint;
  const v = refB + (b - refB) * tint;
  return oklchToHex(refL + (l - refL) * 0.42, Math.hypot(u, v), Math.atan2(v, u) * 180 / Math.PI);
}

const ATMOSPHERE = ['#0c1929', '#233749', '#495e72', '#8d939b', '#d6b299'];

function gradeSky(stops) {
  return stops.map((color, i) => {
    const height = i / (stops.length - 1);
    const reference = ATMOSPHERE[Math.round(height * (ATMOSPHERE.length - 1))];
    return grade(color, reference);
  });
}

export function alpineLight(profile) {
  const body = profile.celestial;
  const moon = body.kind === 'moon';
  return {
    ...profile,
    sky: gradeSky(profile.sky),
    ...(profile.skyStops && { skyStops: gradeSky(profile.skyStops) }),
    silhouette: grade(profile.silhouette, '#182630'),
    ...(profile.edgeLight && { edgeLight: grade(profile.edgeLight, '#aeb7b4') }),
    celestial: {
      ...body,
      color: grade(body.color, moon ? '#e3e8e9' : '#ffe6bd', 0.16),
      haloColor: grade(body.haloColor, moon ? '#bdd0db' : '#e9c396', 0.18),
    },
    particles: { ...profile.particles, color: grade(profile.particles.color, '#dacdb7', 0.32) },
  };
}
