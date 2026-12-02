// Visible horizon elevation in degrees, sampled every 0.25° from azimuth
// 296° to 329° at South Mormon Row (43.661452° N, 110.664211° W).
// Viewpoint: https://www.nps.gov/grte/planyourvisit/morowcl.htm
// USGS 3DEP: https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer
// For each bearing, take the highest apparent terrain 0.9–33 km from eye level.
const HORIZON_DEGREES = [
  6.40, 6.61, 6.85, 7.06, 7.19, 7.20, 6.99, 7.05, 7.09, 7.12, 7.00, 6.89,
  6.94, 6.66, 6.45, 6.42, 6.63, 6.78, 7.03, 7.18, 7.15, 6.95, 6.75, 6.92,
  7.19, 7.35, 7.43, 7.46, 7.35, 7.20, 6.82, 6.44, 6.31, 6.16, 6.07, 6.05,
  6.10, 6.19, 6.28, 6.37, 6.48, 6.61, 6.82, 7.10, 7.51, 7.78, 8.05, 8.27,
  8.42, 8.51, 8.56, 8.26, 7.64, 7.21, 7.12, 6.83, 6.69, 6.88, 6.89, 7.03,
  7.18, 7.30, 7.47, 7.27, 7.05, 6.80, 6.69, 6.61, 6.47, 6.39, 6.38, 6.57,
  6.47, 6.55, 6.67, 6.85, 7.03, 7.19, 7.25, 7.21, 6.85, 6.52, 6.41, 6.12,
  5.98, 5.88, 5.79, 5.80, 5.84, 5.80, 5.67, 5.47, 5.36, 5.30, 5.17, 5.07,
  5.04, 4.92, 4.87, 4.73, 4.58, 4.56, 4.52, 4.51, 4.67, 4.67, 4.86, 4.82,
  4.69, 4.68, 4.75, 4.76, 4.78, 4.76, 4.94, 4.89, 4.90, 4.81, 4.85, 4.84,
  4.90, 4.98, 5.00, 5.09, 5.06, 5.07, 5.02, 4.98, 4.86, 4.99, 4.89, 4.75,
  4.70,
];

const START_BEARING = 296;
const BEARING_STEP = 0.25;
const GRAND_TETON_BEARING = 308.5;
const GRAND_TETON_ELEVATION = 8.56;
const GRAND_TETON_PLATE_X = 0.385;

/** Match the geographic skyline to the scale and framing of the granite plate. */
export function tetonSoutheastCrest(u) {
  const bearing = GRAND_TETON_BEARING + (u - GRAND_TETON_PLATE_X) * 32.5;
  const sample = (bearing - START_BEARING) / BEARING_STEP;
  const left = Math.floor(sample);
  if (left < 0 || left + 1 >= HORIZON_DEGREES.length) return null;
  const altitude = HORIZON_DEGREES[left] + (HORIZON_DEGREES[left + 1] - HORIZON_DEGREES[left]) * (sample - left);
  return 0.06 + (GRAND_TETON_ELEVATION - altitude) * 0.19;
}
