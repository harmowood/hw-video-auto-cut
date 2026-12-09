import { basename } from 'node:path';
import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { REPORT_SCHEMA_VERSION, validateIntervals, type Report } from '../report/report.js';

export interface EdlOptions {
  readonly title?: string;
  /** ASCII reel identifier, at most eight characters (default AX). */
  readonly reel?: string;
  /** Supported only for 30000/1001 fps; default is non-drop frame counting. */
  readonly dropFrame?: boolean;
  readonly recordStartFrame?: number;
}

function nominalRate(timebase: Rational): number {
  if (
    !Number.isSafeInteger(timebase.num) ||
    !Number.isSafeInteger(timebase.den) ||
    timebase.num <= 0 ||
    timebase.den <= 0
  )
    throw new Error('Invalid EDL timebase');
  for (const [num, den, nominal] of [
    [24, 1, 24],
    [25, 1, 25],
    [30, 1, 30],
    [24000, 1001, 24],
    [30000, 1001, 30],
  ] as const) {
    if (BigInt(timebase.num) * BigInt(den) === BigInt(timebase.den) * BigInt(num)) return nominal;
  }
  throw new Error('EDL supports only 24, 25, 30, 24000/1001 and 30000/1001 fps');
}

/** SMPTE labels for an absolute frame number; reject rather than wrap a 24-hour timeline. */
export function edlTimecode(frame: number, timebase: Rational, dropFrame = false): string {
  const nominal = nominalRate(timebase);
  const ntsc30 = BigInt(timebase.num) * 1001n === BigInt(timebase.den) * 30000n;
  if (dropFrame && !ntsc30) throw new Error('Drop-frame EDL requires 30000/1001 fps');
  const limit = dropFrame ? 2589408 : nominal * 86400;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= limit)
    throw new Error('EDL frame must be inside the 24-hour timecode range');
  let label = frame;
  if (dropFrame) {
    // Skip two labels each minute except each tenth minute; no actual frames are discarded.
    const tenMinutes = Math.floor(frame / 17982);
    const remainder = frame % 17982;
    const skippedMinutes = Math.max(0, Math.floor((remainder - 2) / 1798));
    label += tenMinutes * 18 + skippedMinutes * 2;
  }
  const ff = label % nominal;
  const seconds = Math.floor(label / nominal);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}${dropFrame ? ';' : ':'}${pad(ff)}`;
}

function comment(value: string): string {
  if (
    value.trim() === '' ||
    Array.from(value).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    throw new Error('EDL metadata must be a nonempty single line');
  return value;
}

/** Video-only CMX 3600 cuts, zero-based source timecode and contiguous record timecode. */
export function buildEdl(
  source: string,
  intervals: readonly Interval[],
  totalFrames: number,
  timebase: Rational,
  options: EdlOptions = {},
): string {
  if (!Number.isSafeInteger(totalFrames) || totalFrames <= 0)
    throw new Error('Invalid EDL source length');
  validateIntervals(intervals, totalFrames);
  if (intervals.length === 0) throw new Error('No kept intervals to export as EDL');
  if (intervals.length > 999)
    throw new Error(
      'CMX 3600 export is limited to 999 events. Try increasing --min-cut or --min-clip to reduce the event count.',
    );
  const sourcePath = comment(source);
  const clip = comment(basename(sourcePath));
  const title = comment(options.title ?? clip);
  const reel = options.reel ?? 'AX';
  if (!/^[A-Za-z0-9_]{1,8}$/.test(reel))
    throw new Error('EDL reel must be 1-8 ASCII letters, digits or underscores');
  const drop = options.dropFrame ?? false;
  let cursor = options.recordStartFrame ?? 0;
  edlTimecode(cursor, timebase, drop);
  const lines = [`TITLE: ${title}`, `FCM: ${drop ? 'DROP FRAME' : 'NON-DROP FRAME'}`, ''];
  intervals.forEach(({ start, end }, index) => {
    const recordEnd = cursor + end - start;
    const times = [start, end, cursor, recordEnd].map((frame) =>
      edlTimecode(frame, timebase, drop),
    );
    lines.push(
      `${String(index + 1).padStart(3, '0')}  ${reel.padEnd(8)} V     C        ${times.join(' ')}`,
      `* FROM CLIP NAME: ${clip}`,
      `* SOURCE FILE: ${sourcePath}`,
      '',
    );
    cursor = recordEnd;
  });
  return `${lines.join('\n')}\n`;
}

/** Recompute record timing from authoritative source frames; never trust derived report seconds. */
export function reportToEdl(report: Report, options: EdlOptions = {}): string {
  if (report.schema_version !== REPORT_SCHEMA_VERSION)
    throw new Error('Unsupported report schema for EDL');
  return buildEdl(
    report.input.path,
    report.kept.map((v) => ({ start: v.start_frame, end: v.end_frame })),
    report.input.frames,
    report.timebase,
    options,
  );
}
