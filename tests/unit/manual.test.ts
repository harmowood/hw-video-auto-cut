import { describe, expect, it } from 'vitest';
import {
  applyManualOverrides,
  parseManualRange,
  resolveManualRanges,
} from '../../src/core/manual.js';
import { maskToIntervals } from '../../src/core/intervals.js';

const tb = { num: 30, den: 1 };
const resolve = (text: string, total = 100000) =>
  resolveManualRanges([parseManualRange(text)], tb, total)[0];

describe('manual source ranges', () => {
  it.each([
    ['1-2', 30, 60],
    ['100ms-200ms', 3, 6],
    ['1f-2f', 1, 2],
    ['00:01-00:02', 30, 60],
    ['12:30-13:10', 22500, 23700],
    ['01:02:03-01:02:04.5', 111690, 111735],
    ['0f-0.1s', 0, 3],
  ] as const)('resolves %s to [%s, %s)', (text, start, end) => {
    expect(resolve(text, 200000)).toEqual({ start, end });
  });

  it('uses ADR millisecond rounding and NTSC timebase', () => {
    expect(resolve('0.05-0.1')).toEqual({ start: 2, end: 3 });
    expect(resolveManualRanges([parseManualRange('1-2')], { num: 30000, den: 1001 }, 120)).toEqual([
      { start: 30, end: 60 },
    ]);
    expect(resolve('0.0495-0.1')).toEqual({ start: 2, end: 3 });
  });

  it.each([
    '',
    '1',
    '1-',
    '-1-2',
    '2-1',
    '0-0',
    'NaN-2',
    'Infinity-2',
    '0.5f-2f',
    '00:60-01:02',
    '01:60:00-02:00:00',
    '1:2:3:4-2:3:4:5',
    '0.0001-0.0002',
  ])('rejects invalid range %j', (text) => {
    expect(() => parseManualRange(text)).toThrow();
  });

  it('rejects out-of-bounds or frame-collapsed intervals instead of clipping', () => {
    for (const text of ['0-5', '0.001-0.002', '120f-121f'])
      expect(() => resolve(text, 120)).toThrow();
    expect(resolve('0-4', 120)).toEqual({ start: 0, end: 120 });
  });

  it('validates direct API endpoint/timebase/source values', () => {
    expect(() => resolveManualRanges([parseManualRange('0-1')], { num: 0, den: 1 }, 120)).toThrow();
    expect(() => resolveManualRanges([parseManualRange('0-1')], tb, -1)).toThrow();
    expect(() =>
      resolveManualRanges(
        [{ start: { kind: 'seconds', milliseconds: -1 }, end: { kind: 'frames', frames: 2 } }],
        tb,
        120,
      ),
    ).toThrow();
  });
});

describe('manual mask overrides', () => {
  it('keeps an otherwise removed single frame without changing its neighbors or input', () => {
    const mask = [false, false, false];
    const result = applyManualOverrides(mask, [{ start: 1, end: 2 }], []);
    expect(result).toEqual([false, true, false]);
    expect(mask).toEqual([false, false, false]);
  });

  it('cuts explicitly and leaves automatic decisions elsewhere untouched', () => {
    expect(applyManualOverrides([true, true, false, true], [], [{ start: 1, end: 3 }])).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  it('unions duplicate/overlapping same-action ranges in any order', () => {
    expect(
      maskToIntervals(
        applyManualOverrides(
          [false, false, false, false],
          [
            { start: 2, end: 4 },
            { start: 0, end: 3 },
            { start: 2, end: 4 },
          ],
          [],
        ),
      ),
    ).toEqual([{ start: 0, end: 4 }]);
  });

  it('allows touching half-open keep/cut boundaries', () => {
    expect(
      applyManualOverrides(
        [false, false, true, true],
        [{ start: 0, end: 2 }],
        [{ start: 2, end: 4 }],
      ),
    ).toEqual([true, true, false, false]);
  });

  it('rejects conflicting manual actions before modifying anything', () => {
    const mask = [false, true, false];
    expect(() =>
      applyManualOverrides(mask, [{ start: 0, end: 2 }], [{ start: 1, end: 3 }]),
    ).toThrow('overlap');
    expect(mask).toEqual([false, true, false]);
  });

  it('validates ranges and handles an empty source without overrides', () => {
    expect(applyManualOverrides([], [], [])).toEqual([]);
    expect(() => applyManualOverrides([false], [{ start: 0, end: 2 }], [])).toThrow();
    expect(() => applyManualOverrides([false], [], [{ start: -1, end: 1 }])).toThrow();
  });
});
