// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/lib/editutil.nim (`smoothing`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: The result is returned as a new array instead of mutating the input.
import type { Mask } from './mask.js';

function sameMask(a: Mask, b: Mask): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Port of `smoothing` (Auto-Editor 31.11.0, src/lib/editutil.nim).
 * Removes kept runs shorter than `minClip` frames and turns cut runs shorter than `minCut`
 * frames into kept ones, repeating until the mask stops changing. Returns a new array.
 */
export function smooth(mask: Mask, minCut: number, minClip: number): Mask {
  let value = [...mask];
  let prev: Mask = [];
  let prev2: Mask = [];
  // Checking two states back also exits the 2-cycle a lone short run could cause.
  while (!sameMask(prev, value) && !sameMask(prev2, value)) {
    prev2 = prev;
    prev = value;
    const next = [...prev];
    const last = prev.length - 1;

    let startP = 0;
    let active = false;
    prev.forEach((item, j) => {
      if (item) {
        if (!active) {
          startP = j;
          active = true;
        }
        if (j === last && j - startP + 1 < minClip) {
          for (let i = startP; i < prev.length; i++) next[i] = false;
        }
      } else if (active) {
        if (j - startP < minClip) for (let i = startP; i < j; i++) next[i] = false;
        active = false;
      }
    });

    startP = 0;
    active = false;
    prev.forEach((item, j) => {
      if (!item) {
        if (!active) {
          startP = j;
          active = true;
        }
        if (j === last && j - startP + 1 < minCut) {
          for (let i = startP; i < prev.length; i++) next[i] = true;
        }
      } else if (active) {
        if (j - startP < minCut) for (let i = startP; i < j; i++) next[i] = true;
        active = false;
      }
    });

    value = next;
  }
  return value;
}
