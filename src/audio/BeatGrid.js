/** Quarter-note period at the playhead, from the two surrounding measured
 * bars. A pickup uses the first interval and a partial last bar the last.
 * Free-time recordings have no grid and keep the live kick estimate.
 * Search by time so a seek costs the same as an ordinary playback step. */
export function localBeatPeriodMs(bars, nowMs, fallbackMs, beatAnchor = null) {
  if (!bars || bars.length < 2 || !Number.isFinite(nowMs)) return fallbackMs;
  let lo = 0, hi = bars.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].ms <= nowMs) lo = mid;
    else hi = mid - 1;
  }
  const bar = bars[lo];
  const quarters = (bar.numerator ?? 4) * 4 / (bar.denominator ?? 4);
  const periodMs = (bars[lo + 1].ms - bar.ms) / quarters;
  if (!(periodMs > 0) || !Number.isFinite(periodMs)) return fallbackMs;
  beatAnchor?.followBar(bar.ms);
  return periodMs;
}
