import { describe, expect, it } from 'vitest';
import {
  buildReport,
  complement,
  framesToSeconds,
  REPORT_SCHEMA_VERSION,
  reportToJson,
  validateIntervals,
  type ReportInput,
} from '../../src/report/report.js';

const tb30 = { num: 30, den: 1 };

const base = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  tool: { name: 'hwvac', version: '0.0.0' },
  path: 'D:\\obs\\録画 1.mkv',
  totalFrames: 120,
  timebase: tb30,
  mode: { requested: 'auto', used: 'combined' },
  settings: { threshold_audio: 0.04, threshold_motion: 0.02, margin_frames: 6, region: null },
  // The result of Auto-Editor 31.11.0 for the `(or audio motion)` golden case.
  kept: [
    { start: 0, end: 67 },
    { start: 84, end: 120 },
  ],
  ...overrides,
});

describe('framesToSeconds', () => {
  it('is exact for whole frame rates and rounds to 6 decimals otherwise', () => {
    expect(framesToSeconds(30, tb30)).toBe(1);
    expect(framesToSeconds(1, tb30)).toBe(0.033333);
    expect(framesToSeconds(30000, { num: 30000, den: 1001 })).toBe(1001);
    expect(framesToSeconds(1, { num: 30000, den: 1001 })).toBe(0.033367);
    expect(framesToSeconds(0, tb30)).toBe(0);
  });
});

describe('validateIntervals and complement', () => {
  it('accepts sorted, non-overlapping intervals inside the input', () => {
    expect(() => {
      validateIntervals(
        [
          { start: 0, end: 5 },
          { start: 5, end: 9 },
        ],
        10,
      );
    }).not.toThrow();
    expect(() => {
      validateIntervals([], 0);
    }).not.toThrow();
  });
  it('rejects anything else', () => {
    expect(() => {
      validateIntervals([{ start: 3, end: 3 }], 10);
    }).toThrow(/Empty or reversed/);
    expect(() => {
      validateIntervals(
        [
          { start: 5, end: 9 },
          { start: 2, end: 4 },
        ],
        10,
      );
    }).toThrow(/sorted/);
    expect(() => {
      validateIntervals(
        [
          { start: 0, end: 6 },
          { start: 5, end: 9 },
        ],
        10,
      );
    }).toThrow(/overlap/);
    expect(() => {
      validateIntervals([{ start: 0, end: 11 }], 10);
    }).toThrow(/past the 10 frames/);
    expect(() => {
      validateIntervals([{ start: 0.5, end: 3 }], 10);
    }).toThrow(/whole frames/);
  });
  it('returns the gaps, including the ends', () => {
    expect(
      complement(
        [
          { start: 2, end: 4 },
          { start: 6, end: 8 },
        ],
        10,
      ),
    ).toEqual([
      { start: 0, end: 2 },
      { start: 4, end: 6 },
      { start: 8, end: 10 },
    ]);
    expect(complement([], 10)).toEqual([{ start: 0, end: 10 }]);
    expect(complement([{ start: 0, end: 10 }], 10)).toEqual([]);
  });
});

describe('buildReport', () => {
  it('maps kept segments to the output and lists what was removed', () => {
    const report = buildReport(base());
    expect(report.schema_version).toBe(REPORT_SCHEMA_VERSION);
    expect(report.status).toBe('ok');
    expect(report.kept).toEqual([
      {
        start_frame: 0,
        end_frame: 67,
        start_seconds: 0,
        end_seconds: 2.233333,
        output_start_frame: 0,
        output_end_frame: 67,
        output_start_seconds: 0,
        output_end_seconds: 2.233333,
      },
      {
        start_frame: 84,
        end_frame: 120,
        start_seconds: 2.8,
        end_seconds: 4,
        output_start_frame: 67,
        output_end_frame: 103,
        output_start_seconds: 2.233333,
        output_end_seconds: 3.433333,
      },
    ]);
    expect(report.removed).toEqual([
      { start_frame: 67, end_frame: 84, start_seconds: 2.233333, end_seconds: 2.8 },
    ]);
    expect(report.summary).toEqual({
      kept_frames: 103,
      removed_frames: 17,
      kept_seconds: 3.433333,
      removed_seconds: 0.566667,
      kept_ratio: 0.858333,
      kept_segments: 2,
      removed_segments: 1,
    });
    expect(report.input).toEqual({ path: 'D:\\obs\\録画 1.mkv', frames: 120, duration_seconds: 4 });
    expect(report.timebase).toEqual({ num: 30, den: 1, fps: 30 });
    expect(report.warnings).toEqual([]);
  });

  it('keeps kept and removed frames adding up to the input', () => {
    const report = buildReport(base());
    expect(report.summary.kept_frames + report.summary.removed_frames).toBe(report.input.frames);
    const lastKept = report.kept[report.kept.length - 1];
    expect(lastKept?.output_end_frame).toBe(report.summary.kept_frames);
  });

  it('records the requested and the used mode and the resolved settings', () => {
    const report = buildReport(base());
    expect(report.mode).toEqual({ requested: 'auto', used: 'combined' });
    expect(report.settings).toEqual({
      threshold_audio: 0.04,
      threshold_motion: 0.02,
      margin_frames: 6,
      region: null,
    });
  });

  it('flags the case where everything is removed, without writing any segment', () => {
    const report = buildReport(base({ kept: [] }));
    expect(report.status).toBe('all_removed');
    expect(report.kept).toEqual([]);
    expect(report.removed).toHaveLength(1);
    expect(report.summary.kept_ratio).toBe(0);
    expect(report.warnings.map((w) => w.code)).toEqual(['all-removed']);
  });

  it('flags the case where everything is kept', () => {
    const report = buildReport(base({ kept: [{ start: 0, end: 120 }] }));
    expect(report.status).toBe('all_kept');
    expect(report.removed).toEqual([]);
    expect(report.summary.kept_ratio).toBe(1);
    expect(report.warnings.map((w) => w.code)).toEqual(['all-kept']);
  });

  it('keeps the given warnings first and handles an empty input', () => {
    const warning = { code: 'no-audio-track', message: 'No audio track; used motion only.' };
    const report = buildReport(base({ warnings: [warning], kept: [] }));
    expect(report.warnings.map((w) => w.code)).toEqual(['no-audio-track', 'all-removed']);
    const empty = buildReport(base({ totalFrames: 0, kept: [] }));
    expect(empty.status).toBe('ok');
    expect(empty.summary.kept_ratio).toBe(0);
    expect(empty.warnings).toEqual([]);
  });

  it('maps fast-forwarded parts to the output without touching the kept ones', () => {
    const report = buildReport(base({ removedSpeed: 8 }));
    expect(report.removed_speed).toBe(8);
    // 17 removed frames at 8x leave ceil(17 / 8) = 3 frames.
    expect(report.removed).toEqual([
      expect.objectContaining({
        start_frame: 67,
        end_frame: 84,
        output_start_frame: 67,
        output_end_frame: 70,
        output_end_seconds: 2.333333,
      }),
    ]);
    expect(report.kept.map((v) => [v.output_start_frame, v.output_end_frame])).toEqual([
      [0, 67],
      [70, 106],
    ]);
    expect(report.summary).toMatchObject({
      kept_frames: 103,
      removed_frames: 17,
      output_frames: 106,
      output_seconds: 3.533333,
    });
    const all = buildReport(base({ removedSpeed: 8, kept: [] }));
    expect(all).toMatchObject({ status: 'all_removed', summary: { output_frames: 15 } });
    expect(all.warnings[0]?.message).not.toContain('no video');
    expect(() => buildReport(base({ removedSpeed: 1 }))).toThrow(/2 to 64/);
    const cut = buildReport(base());
    expect(cut).not.toHaveProperty('removed_speed');
    expect(cut.removed[0]).not.toHaveProperty('output_start_frame');
  });

  it('uses the exact rational timebase for 29.97 fps', () => {
    const report = buildReport(
      base({
        timebase: { num: 30000, den: 1001 },
        totalFrames: 30000,
        kept: [{ start: 0, end: 30000 }],
      }),
    );
    expect(report.input.duration_seconds).toBe(1001);
    expect(report.timebase.fps).toBeCloseTo(29.97003, 5);
  });

  it('rejects invalid input', () => {
    expect(() => buildReport(base({ totalFrames: -1 }))).toThrow();
    expect(() => buildReport(base({ totalFrames: 1.5, kept: [] }))).toThrow();
    expect(() => buildReport(base({ timebase: { num: 0, den: 1 } }))).toThrow(/positive/);
    expect(() => buildReport(base({ kept: [{ start: 100, end: 130 }] }))).toThrow(/past the/);
  });
});

describe('reportToJson', () => {
  it('is valid JSON that round-trips, ends with a newline, and keeps a stable key order', () => {
    const report = buildReport(base());
    const text = reportToJson(report);
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toEqual(report);
    expect(Object.keys(JSON.parse(text) as object)).toEqual([
      'schema_version',
      'tool',
      'input',
      'timebase',
      'mode',
      'settings',
      'status',
      'summary',
      'kept',
      'removed',
      'warnings',
    ]);
  });
  it('keeps Japanese and Windows paths intact', () => {
    const parsed = JSON.parse(reportToJson(buildReport(base()))) as { input: { path: string } };
    expect(parsed.input.path).toBe('D:\\obs\\録画 1.mkv');
  });
});
