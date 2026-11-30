// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/media.nim (`makeSaneTimebase`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: The rational approximation uses continued fractions instead of libav's `av_d2q`.
import { roundHalfAwayFromZero } from './units.js';

/** A rational number of frames per second; `den` is never 0. */
export interface Rational {
  readonly num: number;
  readonly den: number;
}

export const DEFAULT_TIMEBASE: Rational = { num: 30, den: 1 };

export function rationalToFloat(r: Rational): number {
  return r.num / r.den;
}

/** Parse an ffprobe rate such as `30000/1001` or `30/1`; returns undefined for `0/0` or junk. */
export function parseRational(text: string): Rational | undefined {
  const match = /^(\d+)\/(\d+)$/.exec(text);
  if (match === null) return undefined;
  const num = Number(match[1]);
  const den = Number(match[2]);
  return den > 0 && num > 0 ? { num, den } : undefined;
}

/** Best rational approximation of `x` with a denominator of at most `maxDen` (continued fractions). */
function approximate(x: number, maxDen: number): Rational {
  let [h0, h1] = [0, 1];
  let [k0, k1] = [1, 0];
  let value = x;
  for (let i = 0; i < 64; i++) {
    const a = Math.floor(value);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > maxDen) break;
    [h0, h1] = [h1, h2];
    [k0, k1] = [k1, k2];
    const frac = value - a;
    if (frac < 1e-12) break;
    value = 1 / frac;
  }
  return { num: h1, den: k1 };
}

function round2(x: number): number {
  return roundHalfAwayFromZero(x * 100) / 100;
}

/**
 * Port of `makeSaneTimebase` (Auto-Editor 31.11.0, src/media.nim): round the rate to two decimals
 * and snap NTSC rates (n * 1000 / 1001) to their exact fractions. An invalid rate gives 30/1.
 */
export function makeSaneTimebase(rate: Rational | undefined): Rational {
  if (rate === undefined) return DEFAULT_TIMEBASE;
  const rounded = round2(rationalToFloat(rate));
  for (const n of [15, 24, 30, 48, 60, 120, 240]) {
    if (rounded === round2((n * 1000) / 1001)) return { num: n * 1000, den: 1001 };
  }
  return approximate(rounded, 1_000_000);
}
