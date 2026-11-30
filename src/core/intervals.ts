import type { Mask } from './mask.js';

/** A half-open interval `[start, end)` of timebase frame indexes. */
export interface Interval {
  readonly start: number;
  readonly end: number;
}

/** Kept runs of a mask as sorted, non-overlapping, non-adjacent half-open intervals. */
export function maskToIntervals(mask: Mask): Interval[] {
  const intervals: Interval[] = [];
  let start = -1;
  mask.forEach((kept, i) => {
    if (kept && start < 0) start = i;
    if (!kept && start >= 0) {
      intervals.push({ start, end: i });
      start = -1;
    }
  });
  if (start >= 0) intervals.push({ start, end: mask.length });
  return intervals;
}

/** Total number of frames in the intervals. */
export function totalFrames(intervals: readonly Interval[]): number {
  return intervals.reduce((sum, { start, end }) => sum + (end - start), 0);
}
