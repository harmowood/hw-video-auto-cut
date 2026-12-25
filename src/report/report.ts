import type { Interval } from '../core/intervals.js';
import { rationalToFloat, type Rational } from '../core/timebase.js';
import { roundHalfAwayFromZero } from '../core/units.js';

/**
 * The JSON report of one analyzed input (Issue #8; format documented in docs/report-format.md).
 *
 * Time is expressed twice. The integers (`*_frame`) are authoritative: indexes of timebase frames
 * (ADR 0001), where an interval `[start, end)` includes its start and excludes its end. The
 * `*_seconds` values are derived for convenience from `frame × den / num`, rounded to
 * {@link SECONDS_DECIMALS} decimals, and must never be fed back into a calculation.
 */
export const REPORT_SCHEMA_VERSION = 1;
export const SECONDS_DECIMALS = 6;

export type ReportStatus = 'ok' | 'all_kept' | 'all_removed';

export interface ReportWarning {
  /** Stable, machine-readable identifier such as `no-audio-track`. */
  readonly code: string;
  /** Human-readable explanation. */
  readonly message: string;
}

export type SettingValue = string | number | boolean | null;

export interface ReportInput {
  readonly tool: { readonly name: string; readonly version: string };
  /** The input path as given on the command line. */
  readonly path: string;
  /** Length of the analysis in timebase frames (the length of the masks). */
  readonly totalFrames: number;
  readonly timebase: Rational;
  /** The mode that was asked for (for example `auto`) and the one that was used. */
  readonly mode: { readonly requested: string; readonly used: string };
  /** The resolved settings (thresholds, margins, minimum durations, ...), as `name: value`. */
  readonly settings: Readonly<Record<string, SettingValue>>;
  /** The kept intervals in source frames: sorted, non-overlapping, inside `[0, totalFrames)`. */
  readonly kept: readonly Interval[];
  readonly warnings?: readonly ReportWarning[];
  /** Fast-forward the removed intervals at this integer speed instead of cutting them. */
  readonly removedSpeed?: number;
}

export interface TimeRange {
  readonly start_frame: number;
  readonly end_frame: number;
  readonly start_seconds: number;
  readonly end_seconds: number;
}

/** Where a segment starts and ends in the output video. */
export interface OutputRange {
  readonly output_start_frame: number;
  readonly output_end_frame: number;
  readonly output_start_seconds: number;
  readonly output_end_seconds: number;
}

export type KeptSegment = TimeRange & OutputRange;
/** The output range is present only when removed segments are fast-forwarded. */
export type RemovedSegment = TimeRange & Partial<OutputRange>;

/** Part of the source and its place in the output; every `frameStep`-th frame is shown. */
export interface SpeedSegment {
  readonly source: Interval;
  readonly output: Interval;
  readonly frameStep: number;
}

export interface Report {
  readonly schema_version: number;
  readonly tool: { readonly name: string; readonly version: string };
  readonly input: {
    readonly path: string;
    readonly frames: number;
    readonly duration_seconds: number;
  };
  readonly timebase: { readonly num: number; readonly den: number; readonly fps: number };
  readonly mode: { readonly requested: string; readonly used: string };
  readonly settings: Readonly<Record<string, SettingValue>>;
  readonly status: ReportStatus;
  /** Speed of the removed segments; absent when they are cut. */
  readonly removed_speed?: number;
  readonly summary: {
    readonly kept_frames: number;
    readonly removed_frames: number;
    readonly kept_seconds: number;
    readonly removed_seconds: number;
    /** Share of the input that is kept, 0..1, rounded to 6 decimals; 0 for an empty input. */
    readonly kept_ratio: number;
    readonly kept_segments: number;
    readonly removed_segments: number;
    /** Length of the output; present only with `removed_speed`. */
    readonly output_frames?: number;
    readonly output_seconds?: number;
  };
  readonly kept: readonly KeptSegment[];
  readonly removed: readonly RemovedSegment[];
  readonly warnings: readonly ReportWarning[];
}

/** Seconds of a frame index (`frame × den / num`), rounded to the report's precision. */
export function framesToSeconds(frames: number, timebase: Rational): number {
  const factor = 10 ** SECONDS_DECIMALS;
  return roundHalfAwayFromZero(((frames * timebase.den) / timebase.num) * factor) / factor;
}

/** Throw unless the intervals are sorted, non-empty, non-overlapping, and inside `[0, total)`. */
export function validateIntervals(intervals: readonly Interval[], totalFrames: number): void {
  let previousEnd = 0;
  for (const { start, end } of intervals) {
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      throw new Error(`Interval bounds must be whole frames: [${String(start)}, ${String(end)})`);
    }
    if (!(end > start))
      throw new Error(`Empty or reversed interval: [${String(start)}, ${String(end)})`);
    if (start < previousEnd) {
      throw new Error(
        `Intervals must be sorted and must not overlap: [${String(start)}, ${String(end)})`,
      );
    }
    if (end > totalFrames) {
      throw new Error(
        `Interval [${String(start)}, ${String(end)}) is past the ${String(totalFrames)} frames`,
      );
    }
    previousEnd = end;
  }
}

/** The gaps between the kept intervals, i.e. what the cut removes. */
export function complement(kept: readonly Interval[], totalFrames: number): Interval[] {
  const removed: Interval[] = [];
  let cursor = 0;
  for (const { start, end } of kept) {
    if (start > cursor) removed.push({ start: cursor, end: start });
    cursor = end;
  }
  if (cursor < totalFrames) removed.push({ start: cursor, end: totalFrames });
  return removed;
}

/** Every part of the source in order: kept at full speed, the rest at `speed`. */
export function speedSegments(
  kept: readonly Interval[],
  totalFrames: number,
  speed: number,
): SpeedSegment[] {
  if (!Number.isSafeInteger(speed) || speed < 2 || speed > 64)
    throw new Error('Fast-forward speed must be an integer from 2 to 64');
  validateIntervals(kept, totalFrames);
  let cursor = 0;
  return [
    ...kept.map((source) => ({ source, frameStep: 1 })),
    ...complement(kept, totalFrames).map((source) => ({ source, frameStep: speed })),
  ]
    .sort((a, b) => a.source.start - b.source.start)
    .map(({ source, frameStep }) => {
      const start = cursor;
      cursor += Math.ceil((source.end - source.start) / frameStep);
      return { source, frameStep, output: { start, end: cursor } };
    });
}

function outputRange(interval: Interval, timebase: Rational): OutputRange {
  return {
    output_start_frame: interval.start,
    output_end_frame: interval.end,
    output_start_seconds: framesToSeconds(interval.start, timebase),
    output_end_seconds: framesToSeconds(interval.end, timebase),
  };
}

function range(interval: Interval, timebase: Rational): TimeRange {
  return {
    start_frame: interval.start,
    end_frame: interval.end,
    start_seconds: framesToSeconds(interval.start, timebase),
    end_seconds: framesToSeconds(interval.end, timebase),
  };
}

/**
 * Build the report. Whole-input outcomes are flagged instead of hidden: nothing kept gives
 * `all_removed` and the warning `all-removed` (no video is written, unless `removedSpeed` turns it
 * into one long fast-forward); everything kept gives
 * `all_kept`. Warnings passed in are kept first, in the given order.
 */
export function buildReport(input: ReportInput): Report {
  const { timebase, totalFrames } = input;
  if (!Number.isInteger(totalFrames) || totalFrames < 0) {
    throw new Error(
      `The number of frames must be a whole number of at least 0: ${String(totalFrames)}`,
    );
  }
  if (!(timebase.num > 0 && timebase.den > 0)) throw new Error('The timebase must be positive');
  validateIntervals(input.kept, totalFrames);

  const { removedSpeed } = input;
  const segments =
    removedSpeed === undefined
      ? undefined
      : speedSegments(input.kept, totalFrames, removedSpeed).map((segment) => ({
          fast: segment.frameStep !== 1,
          times: { ...range(segment.source, timebase), ...outputRange(segment.output, timebase) },
        }));
  let keptFrames = 0;
  const joined = input.kept.map((interval) => {
    const start = keptFrames;
    keptFrames += interval.end - interval.start;
    return {
      ...range(interval, timebase),
      ...outputRange({ start, end: keptFrames }, timebase),
    };
  });
  const kept: KeptSegment[] =
    segments?.filter(({ fast }) => !fast).map(({ times }) => times) ?? joined;
  const removed: RemovedSegment[] =
    segments?.filter(({ fast }) => fast).map(({ times }) => times) ??
    complement(input.kept, totalFrames).map((interval) => range(interval, timebase));
  const outputFrames = segments?.at(-1)?.times.output_end_frame ?? 0;
  const removedFrames = totalFrames - keptFrames;

  const status: ReportStatus =
    totalFrames > 0 && keptFrames === 0
      ? 'all_removed'
      : totalFrames > 0 && removedFrames === 0
        ? 'all_kept'
        : 'ok';
  const warnings = [...(input.warnings ?? [])];
  if (status === 'all_removed') {
    warnings.push({
      code: 'all-removed',
      message:
        removedSpeed === undefined
          ? 'Every frame was removed; no video is written. Lower the threshold or check the input.'
          : 'No part is kept at normal speed; the whole video is fast-forwarded.',
    });
  } else if (status === 'all_kept') {
    warnings.push({
      code: 'all-kept',
      message:
        removedSpeed === undefined
          ? 'Every frame was kept; nothing would be cut.'
          : 'Every frame was kept; nothing would be fast-forwarded.',
    });
  }

  const ratioFactor = 10 ** SECONDS_DECIMALS;
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    tool: { name: input.tool.name, version: input.tool.version },
    input: {
      path: input.path,
      frames: totalFrames,
      duration_seconds: framesToSeconds(totalFrames, timebase),
    },
    timebase: { num: timebase.num, den: timebase.den, fps: rationalToFloat(timebase) },
    mode: { requested: input.mode.requested, used: input.mode.used },
    settings: { ...input.settings },
    status,
    ...(removedSpeed === undefined ? {} : { removed_speed: removedSpeed }),
    summary: {
      kept_frames: keptFrames,
      removed_frames: removedFrames,
      kept_seconds: framesToSeconds(keptFrames, timebase),
      removed_seconds: framesToSeconds(removedFrames, timebase),
      kept_ratio:
        totalFrames === 0
          ? 0
          : roundHalfAwayFromZero((keptFrames / totalFrames) * ratioFactor) / ratioFactor,
      kept_segments: kept.length,
      removed_segments: removed.length,
      ...(removedSpeed === undefined
        ? {}
        : {
            output_frames: outputFrames,
            output_seconds: framesToSeconds(outputFrames, timebase),
          }),
    },
    kept,
    removed,
    warnings,
  };
}

/** The report as pretty-printed JSON text with a trailing newline. */
export function reportToJson(report: Report): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
