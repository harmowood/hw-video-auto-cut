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
}

export interface TimeRange {
  readonly start_frame: number;
  readonly end_frame: number;
  readonly start_seconds: number;
  readonly end_seconds: number;
}

export interface KeptSegment extends TimeRange {
  /** Where this segment starts and ends in the output video. */
  readonly output_start_frame: number;
  readonly output_end_frame: number;
  readonly output_start_seconds: number;
  readonly output_end_seconds: number;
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
  readonly summary: {
    readonly kept_frames: number;
    readonly removed_frames: number;
    readonly kept_seconds: number;
    readonly removed_seconds: number;
    /** Share of the input that is kept, 0..1, rounded to 6 decimals; 0 for an empty input. */
    readonly kept_ratio: number;
    readonly kept_segments: number;
    readonly removed_segments: number;
  };
  readonly kept: readonly KeptSegment[];
  readonly removed: readonly TimeRange[];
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
 * `all_removed` and the warning `all-removed` (no video is written); everything kept gives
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

  let outputCursor = 0;
  const kept: KeptSegment[] = input.kept.map((interval) => {
    const length = interval.end - interval.start;
    const segment: KeptSegment = {
      ...range(interval, timebase),
      output_start_frame: outputCursor,
      output_end_frame: outputCursor + length,
      output_start_seconds: framesToSeconds(outputCursor, timebase),
      output_end_seconds: framesToSeconds(outputCursor + length, timebase),
    };
    outputCursor += length;
    return segment;
  });
  const removedIntervals = complement(input.kept, totalFrames);
  const keptFrames = outputCursor;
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
        'Every frame was removed; no video is written. Lower the threshold or check the input.',
    });
  } else if (status === 'all_kept') {
    warnings.push({
      code: 'all-kept',
      message: 'Every frame was kept; nothing would be cut.',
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
      removed_segments: removedIntervals.length,
    },
    kept,
    removed: removedIntervals.map((interval) => range(interval, timebase)),
    warnings,
  };
}

/** The report as pretty-printed JSON text with a trailing newline. */
export function reportToJson(report: Report): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
