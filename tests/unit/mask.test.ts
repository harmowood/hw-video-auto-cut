import { describe, expect, it } from 'vitest';
import { maskToIntervals, totalFrames } from '../../src/core/intervals.js';
import { andMasks, levelsToMask, orMasks } from '../../src/core/mask.js';
import { applyMargin } from '../../src/core/margin.js';
import { smooth } from '../../src/core/smoothing.js';

const bits = (text: string): boolean[] => Array.from(text, (c) => c === '1');
const text = (mask: boolean[]): string => mask.map((v) => (v ? '1' : '0')).join('');

describe('levelsToMask', () => {
  it('keeps levels at or above the threshold', () => {
    expect(levelsToMask([0, 5, 10, 4], 5)).toEqual([false, true, true, false]);
  });
});

describe('orMasks / andMasks (Auto-Editor semantics)', () => {
  it('or pads the shorter mask with false and keeps the longer length', () => {
    expect(text(orMasks(bits('1000'), bits('01')))).toBe('1100');
    expect(text(orMasks(bits('01'), bits('1000')))).toBe('1100');
    expect(orMasks()).toEqual([]);
  });
  it('and truncates to the shortest mask', () => {
    expect(text(andMasks(bits('1110'), bits('011')))).toBe('011');
  });
});

describe('applyMargin', () => {
  it('extends a kept run before and after it', () => {
    expect(text(applyMargin(bits('0000110000'), 2, 1))).toBe(
      '0011110000'.replace('0011110000', '0011111000'),
    );
  });
  it('shrinks with negative margins', () => {
    expect(text(applyMargin(bits('0111111000'), -1, -2))).toBe('0011100000');
  });
  it('uses the original boundaries and does not touch the input', () => {
    const input = bits('01010');
    const out = applyMargin(input, 1, 0);
    expect(text(out)).toBe('11110');
    expect(text(input)).toBe('01010');
  });
  it('does not extend a run that starts at the first frame', () => {
    expect(text(applyMargin(bits('1100'), 3, 0))).toBe('1100');
  });
});

describe('smooth', () => {
  it('removes kept runs shorter than minClip', () => {
    expect(text(smooth(bits('0010000111'), 0, 2))).toBe('0000000111');
  });
  it('fills cut runs shorter than minCut', () => {
    expect(text(smooth(bits('1100111'), 3, 0))).toBe('1111111');
  });
  it('is a no-op with zero limits', () => {
    expect(text(smooth(bits('1010'), 0, 0))).toBe('1010');
  });
  it('terminates on a lone short run (the 2-cycle upstream guards against)', () => {
    expect(text(smooth(bits('111'), 5, 5))).toBe('111');
  });
});

describe('maskToIntervals', () => {
  it('returns half-open runs of kept frames', () => {
    const intervals = maskToIntervals(bits('0110011'));
    expect(intervals).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 7 },
    ]);
    expect(totalFrames(intervals)).toBe(4);
  });
  it('handles empty, all-kept, and all-cut masks', () => {
    expect(maskToIntervals([])).toEqual([]);
    expect(maskToIntervals(bits('111'))).toEqual([{ start: 0, end: 3 }]);
    expect(maskToIntervals(bits('000'))).toEqual([]);
  });
});
