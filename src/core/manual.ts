import type { Interval } from './intervals.js';
import type { Mask } from './mask.js';
import { rationalToFloat, type Rational } from './timebase.js';
import { durationToFrames, parseDuration, type Duration } from './units.js';
import { validateIntervals } from '../report/report.js';

export interface ManualRange {
  readonly start: Duration;
  readonly end: Duration;
}

function endpoint(text: string): Duration {
  let value: Duration;
  if (!text.includes(':')) {
    value = parseDuration(text);
  } else {
    const fields = text.split(':');
    if (
      (fields.length !== 2 && fields.length !== 3) ||
      !fields.slice(0, -1).every((v) => /^\d+$/.test(v)) ||
      !/^\d+(?:\.\d+)?$/.test(fields.at(-1) ?? '')
    )
      throw new Error('Invalid clock time');
    const numbers = fields.map(Number);
    const seconds = numbers.at(-1) ?? NaN;
    const minutes = numbers.at(-2) ?? NaN;
    if (seconds >= 60 || (fields.length === 3 && minutes >= 60))
      throw new Error('Clock minutes/seconds out of range');
    const hours = fields.length === 3 ? (numbers[0] ?? 0) : 0;
    value = parseDuration(`${String(hours * 3600 + minutes * 60 + seconds)}s`);
  }
  const count = value.kind === 'frames' ? value.frames : value.milliseconds;
  if (!Number.isSafeInteger(count) || count < 0)
    throw new Error('Manual endpoints must be finite nonnegative times');
  return value;
}

/** Parse absolute source times: seconds/ms/frames or MM:SS / HH:MM:SS clocks. */
export function parseManualRange(text: string): ManualRange {
  const parts = text.trim().split('-');
  if (parts.length !== 2 || parts.some((v) => v.trim() === ''))
    throw new Error('Manual range must be start-end');
  const range = {
    start: endpoint((parts[0] ?? '').trim()),
    end: endpoint((parts[1] ?? '').trim()),
  };
  if (
    range.start.kind === 'frames' &&
    range.end.kind === 'frames' &&
    range.start.frames >= range.end.frames
  )
    throw new Error('Manual range must have positive length');
  if (
    range.start.kind === 'seconds' &&
    range.end.kind === 'seconds' &&
    range.start.milliseconds >= range.end.milliseconds
  )
    throw new Error('Manual range must have positive length');
  return range;
}

/** Resolve with existing ADR rounding, rejecting ranges that collapse or run outside the video. */
export function resolveManualRanges(
  ranges: readonly ManualRange[],
  timebase: Rational,
  totalFrames: number,
): Interval[] {
  if (
    !Number.isSafeInteger(timebase.num) ||
    !Number.isSafeInteger(timebase.den) ||
    timebase.num <= 0 ||
    timebase.den <= 0 ||
    !Number.isSafeInteger(totalFrames) ||
    totalFrames < 0
  )
    throw new Error('Invalid manual-override timebase or source length');
  const fps = rationalToFloat(timebase);
  return ranges.map((range) => {
    for (const endpoint of [range.start, range.end]) {
      const value = endpoint.kind === 'frames' ? endpoint.frames : endpoint.milliseconds;
      if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid manual endpoint');
    }
    const interval = {
      start: durationToFrames(range.start, fps),
      end: durationToFrames(range.end, fps),
    };
    if (!Number.isSafeInteger(interval.start) || !Number.isSafeInteger(interval.end))
      throw new Error('Manual frame indexes must be safe integers');
    validateIntervals([interval], totalFrames);
    return interval;
  });
}

/** Apply after automatic margin/smoothing. Conflicting manual keep/cut intervals are errors. */
export function applyManualOverrides(
  mask: Mask,
  keep: readonly Interval[],
  cut: readonly Interval[],
): Mask {
  for (const interval of [...keep, ...cut]) validateIntervals([interval], mask.length);
  for (const kept of keep) {
    for (const removed of cut) {
      if (Math.max(kept.start, removed.start) < Math.min(kept.end, removed.end))
        throw new Error('Manual keep/cut ranges overlap');
    }
  }
  const result = [...mask];
  for (const { start, end } of keep) result.fill(true, start, end);
  for (const { start, end } of cut) result.fill(false, start, end);
  return result;
}
