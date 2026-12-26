import { basename } from 'node:path';
import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { REPORT_SCHEMA_VERSION, validateIntervals, type Report } from '../report/report.js';

export interface EdlOptions {
  readonly title?: string;
  /** ASCII reel identifier, at most eight characters (default AX). */
  readonly reel?: string;
  /** Supported only for 30000/1001 and 60000/1001 fps; default is non-drop frame counting. */
  readonly dropFrame?: boolean;
  readonly recordStartFrame?: number;
}

/** Label rates, and whether SMPTE drop-frame counting is defined for them. */
const RATES = [
  { num: 24, den: 1, nominal: 24, drop: false },
  { num: 25, den: 1, nominal: 25, drop: false },
  { num: 30, den: 1, nominal: 30, drop: false },
  { num: 48, den: 1, nominal: 48, drop: false },
  { num: 50, den: 1, nominal: 50, drop: false },
  { num: 60, den: 1, nominal: 60, drop: false },
  { num: 24000, den: 1001, nominal: 24, drop: false },
  { num: 30000, den: 1001, nominal: 30, drop: true },
  { num: 60000, den: 1001, nominal: 60, drop: true },
] as const;

function labelRate(timebase: Rational): (typeof RATES)[number] {
  if (
    !Number.isSafeInteger(timebase.num) ||
    !Number.isSafeInteger(timebase.den) ||
    timebase.num <= 0 ||
    timebase.den <= 0
  )
    throw new Error('Invalid EDL timebase');
  const rate = RATES.find(
    ({ num, den }) => BigInt(timebase.num) * BigInt(den) === BigInt(timebase.den) * BigInt(num),
  );
  if (rate === undefined)
    throw new Error(
      'EDL supports only 24, 25, 30, 48, 50, 60, 24000/1001, 30000/1001 and 60000/1001 fps',
    );
  return rate;
}

/** SMPTE labels for an absolute frame number; reject rather than wrap a 24-hour timeline. */
export function edlTimecode(frame: number, timebase: Rational, dropFrame = false): string {
  const { nominal, drop } = labelRate(timebase);
  if (dropFrame && !drop) throw new Error('Drop-frame EDL requires 30000/1001 or 60000/1001 fps');
  // Skip 2 labels (4 at 59.94) each minute except each tenth; no actual frames are discarded.
  const skipped = nominal / 15;
  const perMinute = nominal * 60 - skipped;
  const perTenMinutes = nominal * 600 - skipped * 9;
  const limit = dropFrame ? perTenMinutes * 144 : nominal * 86400;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= limit)
    throw new Error('EDL frame must be inside the 24-hour timecode range');
  let label = frame;
  if (dropFrame) {
    const tenMinutes = Math.floor(frame / perTenMinutes);
    const remainder = frame % perTenMinutes;
    const skippedMinutes = Math.max(0, Math.floor((remainder - skipped) / perMinute));
    label += tenMinutes * skipped * 9 + skippedMinutes * skipped;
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
  if (report.removed_speed !== undefined)
    throw new Error('EDL export does not support fast-forwarded parts');
  return buildEdl(
    report.input.path,
    report.kept.map((v) => ({ start: v.start_frame, end: v.end_frame })),
    report.input.frames,
    report.timebase,
    options,
  );
}
