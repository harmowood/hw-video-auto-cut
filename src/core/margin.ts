// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/lib/editutil.nim (`mutMargin`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: The result is returned as a new array instead of mutating the input.
import type { Mask } from './mask.js';

/**
 * Port of `mutMargin` (Auto-Editor 31.11.0, src/lib/editutil.nim).
 * Extends (positive) or shrinks (negative) every kept run by `start` frames before it and
 * `end` frames after it. Run boundaries are taken from the input mask, not the partly
 * modified result, exactly like upstream. Returns a new array.
 */
export function applyMargin(mask: Mask, start: number, end: number): Mask {
  const result = [...mask];
  const length = result.length;
  const startIndexes: number[] = [];
  const endIndexes: number[] = [];
  for (let j = 1; j < length; j++) {
    if (mask[j] !== mask[j - 1]) {
      if (mask[j] === true) startIndexes.push(j);
      else endIndexes.push(j);
    }
  }

  if (start > 0) {
    for (const i of startIndexes) for (let k = Math.max(i - start, 0); k < i; k++) result[k] = true;
  }
  if (start < 0) {
    for (const i of startIndexes)
      for (let k = i; k < Math.min(i - start, length); k++) result[k] = false;
  }
  if (end > 0) {
    for (const i of endIndexes)
      for (let k = i; k < Math.min(i + end, length); k++) result[k] = true;
  }
  if (end < 0) {
    for (const i of endIndexes) for (let k = Math.max(i + end, 0); k < i; k++) result[k] = false;
  }
  return result;
}
