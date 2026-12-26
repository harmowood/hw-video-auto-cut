import { describe, expect, it } from 'vitest';
import { buildEdl, edlTimecode, reportToEdl } from '../../src/export/edl.js';
import { buildReport } from '../../src/report/report.js';

const ntsc = { num: 30000, den: 1001 };
const ntsc60 = { num: 60000, den: 1001 };

describe('EDL SMPTE timecode', () => {
  it.each([
    [0, '00:00:00:00'],
    [29, '00:00:00:29'],
    [30, '00:00:01:00'],
    [108000, '01:00:00:00'],
  ] as const)('labels NDF frame %s', (frame, text) => {
    expect(edlTimecode(frame, { num: 30, den: 1 })).toBe(text);
    expect(edlTimecode(frame, ntsc)).toBe(text);
  });

  it.each([
    [0, '00:00:00;00'],
    [1799, '00:00:59;29'],
    [1800, '00:01:00;02'],
    [17982, '00:10:00;00'],
    [107892, '01:00:00;00'],
    [2589407, '23:59:59;29'],
  ] as const)('labels DF frame %s', (frame, text) => {
    expect(edlTimecode(frame, ntsc, true)).toBe(text);
  });

  it('round-trips sample DF frames through an independent inverse count', () => {
    for (let frame = 0; frame <= 107892; frame += 137) {
      const parts = edlTimecode(frame, ntsc, true).split(/[:;]/).map(Number);
      const [h = 0, m = 0, s = 0, f = 0] = parts;
      const minutes = h * 60 + m;
      expect((h * 3600 + m * 60 + s) * 30 + f - 2 * (minutes - Math.floor(minutes / 10))).toBe(
        frame,
      );
      if (m % 10 !== 0 && s === 0) expect(f).toBeGreaterThanOrEqual(2);
    }
  });

  it.each([
    [{ num: 48, den: 1 }, 47, '00:00:00:47'],
    [{ num: 50, den: 1 }, 50 * 3600 + 49, '01:00:00:49'],
    [{ num: 60, den: 1 }, 59, '00:00:00:59'],
    [{ num: 60, den: 1 }, 60 * 61, '00:01:01:00'],
    [ntsc60, 60 * 60, '00:01:00:00'],
  ] as const)('labels high-rate NDF %j frame %s', (rate, frame, text) => {
    expect(edlTimecode(frame, rate)).toBe(text);
  });

  it.each([
    [3599, '00:00:59;59'],
    [3600, '00:01:00;04'],
    [7195, '00:01:59;59'],
    [7196, '00:02:00;04'],
    [35964, '00:10:00;00'],
    [215784, '01:00:00;00'],
    [5178815, '23:59:59;59'],
  ] as const)('labels 59.94 DF frame %s', (frame, text) => {
    expect(edlTimecode(frame, ntsc60, true)).toBe(text);
  });

  it('labels every 59.94 DF frame uniquely and in order for ten minutes', () => {
    const labels = Array.from({ length: 35965 }, (_, frame) => edlTimecode(frame, ntsc60, true));
    expect(labels.every((label, index) => index === 0 || label > (labels[index - 1] ?? ''))).toBe(
      true,
    );
    expect(labels.some((label) => /:0[1-9]:00;0[0-3]$/.test(label))).toBe(false);
  });

  it('supports exact equivalent rational rates and 23.976 NDF', () => {
    expect(edlTimecode(24, { num: 24000, den: 1001 })).toBe('00:00:01:00');
    expect(edlTimecode(1800, { num: 60000, den: 2002 }, true)).toBe('00:01:00;02');
  });

  it('rejects invalid rates, illegal DF and day-wrap', () => {
    for (const frame of [-1, 0.5, NaN, 2592000])
      expect(() => edlTimecode(frame, { num: 30, den: 1 })).toThrow();
    expect(() => edlTimecode(2589408, ntsc, true)).toThrow();
    expect(() => edlTimecode(5178816, ntsc60, true)).toThrow();
    expect(() => edlTimecode(0, { num: 25, den: 1 }, true)).toThrow();
    expect(() => edlTimecode(0, { num: 60, den: 1 }, true)).toThrow();
    expect(() => edlTimecode(0, { num: 31, den: 1 })).toThrow();
    expect(() => edlTimecode(0, { num: 30, den: 0 })).toThrow();
  });
});

describe('video-only CMX 3600 cuts', () => {
  it('writes source in/out and gapless record intervals with clip metadata', () => {
    const output = buildEdl(
      'clip name.mp4',
      [
        { start: 24, end: 48 },
        { start: 72, end: 84 },
      ],
      120,
      { num: 24, den: 1 },
    );
    expect(output).toBe(
      'TITLE: clip name.mp4\nFCM: NON-DROP FRAME\n\n001  AX       V     C        00:00:01:00 00:00:02:00 00:00:00:00 00:00:01:00\n* FROM CLIP NAME: clip name.mp4\n* SOURCE FILE: clip name.mp4\n\n002  AX       V     C        00:00:03:00 00:00:03:12 00:00:01:00 00:00:01:12\n* FROM CLIP NAME: clip name.mp4\n* SOURCE FILE: clip name.mp4\n\n',
    );
  });

  it('supports DF headers, reel/title and a record start offset', () => {
    const edl = buildEdl('clip.mp4', [{ start: 1800, end: 1830 }], 3000, ntsc, {
      dropFrame: true,
      reel: 'CAM_1',
      title: 'Draft cut',
      recordStartFrame: 107892,
    });
    expect(edl).toContain('TITLE: Draft cut\nFCM: DROP FRAME');
    expect(edl).toContain('00:01:00;02 00:01:01;02 01:00:00;00 01:00:01;00');
  });

  it('exports authoritative report frames, ignoring derived record timing and seconds', () => {
    const report = buildReport({
      tool: { name: 'test', version: '1' },
      path: 'clip.mp4',
      totalFrames: 120,
      timebase: { num: 30, den: 1 },
      mode: { requested: 'motion', used: 'motion' },
      settings: {},
      kept: [{ start: 30, end: 60 }],
    });
    const edited = {
      ...report,
      kept: report.kept.map((v) => ({ ...v, start_seconds: 999, output_start_frame: 999 })),
    };
    expect(reportToEdl(edited)).toContain('00:00:01:00 00:00:02:00 00:00:00:00 00:00:01:00');
    expect(() => reportToEdl({ ...report, schema_version: 999 })).toThrow('schema');
  });

  it('rejects empty/invalid intervals and metadata injection', () => {
    const rate = { num: 30, den: 1 };
    expect(() => buildEdl('clip.mp4', [], 120, rate)).toThrow();
    expect(() => buildEdl('clip.mp4', [{ start: 0, end: 121 }], 120, rate)).toThrow();
    for (const source of ['', 'bad\n001 AX V C', 'bad\u0000.mp4'])
      expect(() => buildEdl(source, [{ start: 0, end: 30 }], 120, rate)).toThrow();
    expect(() =>
      buildEdl('clip.mp4', [{ start: 0, end: 30 }], 120, rate, { reel: 'too-long-reel' }),
    ).toThrow();
    expect(() =>
      buildEdl('clip.mp4', [{ start: 0, end: 30 }], 120, rate, { title: 'injected\rtitle' }),
    ).toThrow();
    expect(() =>
      buildEdl('clip.mp4', [{ start: 0, end: 30 }], 120, rate, { recordStartFrame: -1 }),
    ).toThrow();
  });

  it('rejects a report with fast-forwarded parts', () => {
    const report = buildReport({
      tool: { name: 'hwvac', version: '1' },
      path: 'clip.mp4',
      totalFrames: 60,
      timebase: { num: 30, den: 1 },
      mode: { requested: 'motion', used: 'motion' },
      settings: {},
      kept: [{ start: 0, end: 30 }],
      removedSpeed: 8,
    });
    expect(() => reportToEdl(report)).toThrow('fast-forwarded');
  });

  it('rejects more than 999 events', () => {
    expect(() =>
      buildEdl(
        'clip.mp4',
        Array.from({ length: 1000 }, (_, i) => ({ start: i * 2, end: i * 2 + 1 })),
        2000,
        { num: 30, den: 1 },
      ),
    ).toThrow('999');
  });
});
