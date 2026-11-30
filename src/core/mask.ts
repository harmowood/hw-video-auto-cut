// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/edit.nim (`or`, `and`, threshold decision).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: Plain functions over boolean arrays; semantics unchanged.
/** A mask says, for each timebase frame, whether the frame is kept (`true`) or cut (`false`). */
export type Mask = boolean[];

/** Keep a frame when its level is at least the threshold (both are Unorm16 integers). */
export function levelsToMask(levels: ArrayLike<number>, threshold: number): Mask {
  const mask: Mask = new Array<boolean>(levels.length);
  for (let i = 0; i < levels.length; i++) mask[i] = (levels[i] ?? 0) >= threshold;
  return mask;
}

/** `or` of masks, like Auto-Editor's `(or ...)`: as long as the longest, the shorter padded with `false`. */
export function orMasks(...masks: readonly Mask[]): Mask {
  const length = Math.max(0, ...masks.map((m) => m.length));
  const result: Mask = new Array<boolean>(length).fill(false);
  for (const mask of masks) {
    mask.forEach((value, i) => {
      if (value) result[i] = true;
    });
  }
  return result;
}

/** `and` of masks, like Auto-Editor's `(and ...)`: as long as the shortest. */
export function andMasks(...masks: readonly Mask[]): Mask {
  if (masks.length === 0) return [];
  const length = Math.min(...masks.map((m) => m.length));
  const result: Mask = new Array<boolean>(length);
  for (let i = 0; i < length; i++) result[i] = masks.every((m) => m[i] === true);
  return result;
}
