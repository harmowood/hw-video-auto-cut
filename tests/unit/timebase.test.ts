import { describe, expect, it } from 'vitest';
import { makeSaneTimebase, parseRational, rationalToFloat } from '../../src/core/timebase.js';

describe('parseRational', () => {
  it('parses ffprobe rates and rejects invalid ones', () => {
    expect(parseRational('30000/1001')).toEqual({ num: 30000, den: 1001 });
    expect(parseRational('0/0')).toBeUndefined();
    expect(parseRational('abc')).toBeUndefined();
  });
});

describe('makeSaneTimebase', () => {
  it('defaults to 30/1 without a valid rate', () => {
    expect(makeSaneTimebase(undefined)).toEqual({ num: 30, den: 1 });
  });
  it('snaps NTSC rates to n*1000/1001', () => {
    expect(makeSaneTimebase({ num: 2997, den: 100 })).toEqual({ num: 30000, den: 1001 });
    expect(makeSaneTimebase({ num: 30000, den: 1001 })).toEqual({ num: 30000, den: 1001 });
    expect(makeSaneTimebase({ num: 60000, den: 1001 })).toEqual({ num: 60000, den: 1001 });
  });
  it('keeps ordinary rates', () => {
    expect(makeSaneTimebase({ num: 30, den: 1 })).toEqual({ num: 30, den: 1 });
    expect(makeSaneTimebase({ num: 25, den: 1 })).toEqual({ num: 25, den: 1 });
    expect(rationalToFloat(makeSaneTimebase({ num: 12345, den: 1000 }))).toBeCloseTo(12.35, 6);
  });
});

describe('makeSaneTimebase with a variable-frame-rate average', () => {
  it('rounds to two decimals and keeps the fraction (as Auto-Editor does)', () => {
    // avg_frame_rate 1080/59 = 18.3050..., Auto-Editor used 1831/100.
    expect(makeSaneTimebase({ num: 1080, den: 59 })).toEqual({ num: 1831, den: 100 });
  });
});
