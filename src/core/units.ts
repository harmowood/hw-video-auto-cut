// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/util/fun.nim (`parseThres`, `parseTimeSimple`, `toTb`) and src/lib/dnorm16.nim (`toUnorm16`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: A bare duration number means seconds (upstream: frames); see ADR 0001.
/**
 * Units and rounding, following Auto-Editor 31.11.0 (src/util/fun.nim, src/lib/dnorm16.nim)
 * with the one documented difference in ADR 0001: a bare duration number means seconds.
 */

/** Largest value of a 16-bit unsigned normalized level ("Unorm16"). */
export const UNORM16_MAX = 65535;

/** Round half away from zero (Nim's `round`); `Math.round` rounds half toward +Infinity. */
export function roundHalfAwayFromZero(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/**
 * Quantize a 0..1 value to Unorm16 the way Auto-Editor does, in float32 arithmetic:
 * `uint16(clamp(x) * 65535 + 0.5)`. NaN becomes 0.
 */
export function toUnorm16(x: number): number {
  if (Number.isNaN(x)) return 0;
  const clamped = Math.max(0, Math.min(1, Math.fround(x)));
  return Math.floor(Math.fround(Math.fround(clamped * UNORM16_MAX) + 0.5));
}

/** Parse a threshold: `0.04`, `4%`, or `-28dB`. Returns the Unorm16 integer to compare levels with. */
export function parseThreshold(text: string): number {
  const match = /^(-?\d+(?:\.\d+)?)(%|dB)?$/.exec(text.trim());
  if (match === null) throw new Error(`Invalid threshold: ${text}`);
  const num = Number(match[1]);
  const unit = match[2] ?? '';
  let value: number;
  if (unit === '%') value = num / 100;
  else if (unit === 'dB') value = Math.pow(10, num / 20);
  else value = num;
  const asFloat32 = Math.fround(value);
  if (!(asFloat32 >= 0 && asFloat32 <= 1)) {
    throw new Error(`Threshold not in range: ${text} (${String(asFloat32)})`);
  }
  return toUnorm16(asFloat32);
}

export type Duration =
  | { readonly kind: 'seconds'; readonly milliseconds: number }
  | { readonly kind: 'frames'; readonly frames: number };

const SECONDS_UNITS: Readonly<Record<string, number>> = {
  '': 1,
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  ms: 0.001,
};

/**
 * Parse a duration: `0.2s`, `200ms`, `6f` (frames), or a bare number (seconds).
 * Time in seconds is rounded to whole milliseconds first, like upstream.
 */
export function parseDuration(text: string): Duration {
  const match = /^(-?\d+(?:\.\d+)?)(f|frames?|[a-z]*)$/.exec(text.trim());
  if (match === null) throw new Error(`Invalid duration: ${text}`);
  const num = Number(match[1]);
  const unit = match[2] ?? '';
  if (unit === 'f' || unit === 'frame' || unit === 'frames') {
    if (!Number.isInteger(num)) throw new Error(`A frame count must be whole: ${text}`);
    return { kind: 'frames', frames: num };
  }
  const factor = SECONDS_UNITS[unit];
  if (factor === undefined) throw new Error(`Unknown duration unit "${unit}" in: ${text}`);
  return { kind: 'seconds', milliseconds: roundHalfAwayFromZero(num * 1000 * factor) };
}

/** Convert a duration to whole timebase frames (`fps` is frames per second as a float). */
export function durationToFrames(duration: Duration, fps: number): number {
  if (duration.kind === 'frames') return duration.frames;
  return roundHalfAwayFromZero((duration.milliseconds / 1000) * fps);
}
