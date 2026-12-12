// The Reel (Movement VI): a persisted reduced-flash accessibility toggle.
// Guarded against environments with no localStorage (Node's test runner,
// most notably) -- a ReferenceError there is caught exactly like a
// disabled/blocked storage API in a locked-down browser, and both fall
// back to "off" rather than throwing.
const STORAGE_KEY = 'smw:reducedFlash';
const NO_LYRICS_KEY = 'smw:noLyrics';
export const FLASH_CAP = 0.4;

/** A player who has never touched this toggle gets the OS-level signal as
 *  their default rather than a silent "off" -- prefers-reduced-motion was
 *  never consulted here before. An explicit past choice (on OR off) always
 *  wins over it; this only fills the gap before anyone has chosen. */
function prefersReducedMotion() {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

export function getReducedFlash() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null) return stored === '1';
    return prefersReducedMotion();
  } catch { return false; }
}

export function setReducedFlash(v) {
  try { localStorage.setItem(STORAGE_KEY, v ? '1' : '0'); } catch { /* no persistent storage available */ }
}

// "No lyrics": a persisted opt-out from the LRCLIB lyric fetch/prompt that
// runs for dropped audio files. When on, the whole identity/lyrics step is
// skipped -- for songs that have no lyrics, or when the player just doesn't
// want the search. Same storage-guarded pattern as reduced-flash above.
export function getLyricsDisabled() {
  // Double-clicked portable builds start offline. The user can still
  // explicitly enable lyric grounding for this origin.
  const offline = globalThis.location?.protocol === 'file:';
  try {
    const stored = localStorage.getItem(NO_LYRICS_KEY);
    return stored == null ? offline : stored === '1';
  } catch { return offline; }
}

export function setLyricsDisabled(v) {
  try { localStorage.setItem(NO_LYRICS_KEY, v ? '1' : '0'); } catch { /* no persistent storage available */ }
}

/** Caps a flash alpha at FLASH_CAP when reduced-flash is active; a pure pass-through otherwise. */
export function capFlashAlpha(alpha, reducedFlash) {
  return reducedFlash ? Math.min(alpha, FLASH_CAP) : alpha;
}

// capFlashAlpha caps each layer independently, but several landing effects
// (ImpactFX's ignition ring, RippleFX's rings/pulses/puffs, RainbowBrush's
// dabs) draw additively ('lighter') and pile up on the same ground point at
// the same moment -- several independently-capped-at-0.4 layers still sum
// to a blown-out white under additive blending, which is exactly the flash
// reduced-flash is supposed to prevent. Falling back to normal ('source-over')
// compositing for those effects when the toggle is on means overlapping
// layers occlude instead of summing, so the per-layer cap actually holds.
/** Composite operation for a flash-heavy additive effect: 'lighter' normally,
 *  'source-over' under reduced-flash so overlapping capped layers can't sum past the cap. */
export function flashCompositeOp(reducedFlash) {
  return reducedFlash ? 'source-over' : 'lighter';
}

// The groove fingerprint (GrooveFingerprint.js): the one piece of state that
// survives across SONGS, not just across sessions. Everything else in this
// file is a preference the player set; this one the engine learned.
//
// Note the key namespace: `smw:` with a colon, matching every other key here.
const GROOVE_KEY = 'smw:groove';

/** The saved profile blob, or null. Parsing/validation is
 *  GrooveFingerprint.load's job -- it tolerates anything. */
export function getStoredGroove() {
  try { return localStorage.getItem(GROOVE_KEY); } catch { return null; }
}

export function setStoredGroove(profile) {
  try { localStorage.setItem(GROOVE_KEY, JSON.stringify(profile.toJSON())); } catch { /* no persistent storage available */ }
}

export function clearStoredGroove() {
  try { localStorage.removeItem(GROOVE_KEY); } catch { /* no persistent storage available */ }
}

// Manual Bluetooth latency correction. ChoreoClock's outputLatencyMs already
// compensates automatically from AudioContext.baseLatency/outputLatency --
// but most Bluetooth stacks never report a real number there (0, or a wired-
// speaker-sized guess), so every beat-anchored visual leads the sound the
// player actually hears by however much the room's real BT round-trip is
// (commonly 100-200ms). Auto-detection cannot fix what the platform won't
// report; this is the manual trim for exactly that gap. Off by default --
// wired audio, where the automatic figure is usually close, should not pay
// an unrequested extra delay.
const BT_LATENCY_KEY = 'smw:btLatencyTrim';
/** The correction itself. A single flat value, not a slider: this is a
 *  "my headphones are Bluetooth" toggle, not a calibration instrument --
 *  someone who needs a precise number already has the guided tap sync
 *  (LatencyCalibrator.js) for that. 30ms is a deliberately conservative
 *  partial correction -- it will not fully cancel a 150ms BT stack, but it
 *  moves every song in the right direction without a setup step. */
export const BT_LATENCY_TRIM_MS = 30;

export function getBtLatencyTrim() {
  try { return localStorage.getItem(BT_LATENCY_KEY) === '1'; } catch { return false; }
}

export function setBtLatencyTrim(v) {
  try { localStorage.setItem(BT_LATENCY_KEY, v ? '1' : '0'); } catch { /* no persistent storage available */ }
}
