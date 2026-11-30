import { describe, expect, it } from 'vitest';
import { chromaShift, parseRegion, regionToCrop, WHOLE_FRAME } from '../../src/core/region.js';

const yuv420 = chromaShift('yuv420p');

describe('chromaShift', () => {
  it('knows the common YUV families', () => {
    expect(chromaShift('yuv420p')).toEqual({ h: 1, v: 1 });
    expect(chromaShift('yuvj420p')).toEqual({ h: 1, v: 1 });
    expect(chromaShift('yuv420p10le')).toEqual({ h: 1, v: 1 });
    expect(chromaShift('nv12')).toEqual({ h: 1, v: 1 });
    expect(chromaShift('yuv422p')).toEqual({ h: 1, v: 0 });
    expect(chromaShift('yuv440p')).toEqual({ h: 0, v: 1 });
    expect(chromaShift('yuv411p')).toEqual({ h: 2, v: 0 });
    expect(chromaShift('yuv410p')).toEqual({ h: 2, v: 2 });
  });
  it('has no subsampling for 4:4:4, RGB, and gray formats', () => {
    for (const name of ['yuv444p', 'rgb24', 'bgra', 'gbrp', 'gray', 'gray10le', '']) {
      expect(chromaShift(name), name).toEqual({ h: 0, v: 0 });
    }
  });
});

describe('parseRegion', () => {
  it('rejects values outside 0..1 and an empty area', () => {
    expect(() => parseRegion({ x: -0.1, y: 0, w: 1, h: 1 })).toThrow(/x must be in range/);
    expect(() => parseRegion({ x: 0, y: 0, w: 1.5, h: 1 })).toThrow(/w must be in range/);
    expect(() => parseRegion({ x: 0, y: 0, w: 0, h: 1 })).toThrow(/greater than 0/);
    expect(() => parseRegion({ x: 0, y: 0, w: Number.NaN, h: 1 })).toThrow();
  });
});

describe('regionToCrop', () => {
  const hd = { width: 1920, height: 1080 };

  it('returns undefined for the whole frame', () => {
    expect(regionToCrop(hd, WHOLE_FRAME, yuv420)).toBeUndefined();
  });

  it('crops the right half', () => {
    expect(regionToCrop(hd, { x: 0.5, y: 0, w: 0.5, h: 1 }, yuv420)).toEqual({
      x: 960,
      y: 0,
      width: 960,
      height: 1080,
    });
  });

  it('snaps down to the chroma grid so chroma stays aligned with luma', () => {
    // 0.333 * 320 = 106.6 -> 107, snapped to 106; 0.111 * 180 = 20.0 -> 20.
    expect(
      regionToCrop({ width: 320, height: 180 }, { x: 0.333, y: 0.111, w: 0.501, h: 0.777 }, yuv420),
    ).toEqual({ x: 106, y: 20, width: 160, height: 140 });
    // Without subsampling nothing is snapped.
    expect(
      regionToCrop(
        { width: 320, height: 180 },
        { x: 0.333, y: 0.111, w: 0.501, h: 0.777 },
        chromaShift('yuv444p'),
      ),
    ).toEqual({ x: 107, y: 20, width: 160, height: 140 });
  });

  it('clamps the rectangle into the frame', () => {
    const crop = regionToCrop(
      { width: 100, height: 100 },
      { x: 0.9, y: 0.9, w: 0.5, h: 0.5 },
      {
        h: 0,
        v: 0,
      },
    );
    expect(crop).toEqual({ x: 50, y: 50, width: 50, height: 50 });
  });

  it('never returns an empty rectangle', () => {
    const crop = regionToCrop(
      { width: 64, height: 64 },
      { x: 0, y: 0, w: 0.001, h: 0.001 },
      yuv420,
    );
    expect(crop?.width).toBeGreaterThanOrEqual(1);
    expect(crop?.height).toBeGreaterThanOrEqual(1);
  });

  it('gives the geometry confirmed by the exact level comparison with Auto-Editor (reference.test.ts)', () => {
    const frame = { width: 320, height: 180 };
    expect(regionToCrop(frame, { x: 0.3, y: 0.2, w: 0.45, h: 0.55 }, yuv420)).toEqual({
      x: 96,
      y: 36,
      width: 144,
      height: 98,
    });
    expect(regionToCrop(frame, { x: 0, y: 0, w: 0.5, h: 1 }, yuv420)).toEqual({
      x: 0,
      y: 0,
      width: 160,
      height: 180,
    });
  });
});
