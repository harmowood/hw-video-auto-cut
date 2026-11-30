// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/analyze/motion.nim (region cropping in `motionness`) and src/lib/dnorm16.nim (Unorm24 packing).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: the crop rectangle is computed by a pure function; the chroma subsampling comes from the pixel format name instead of libav's pixel format descriptor.
import { roundHalfAwayFromZero } from './units.js';

/** A rectangular part of the picture as fractions (0..1) of its width and height. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A crop rectangle in pixels, as FFmpeg's `crop=w:h:x:y` takes it. */
export interface CropRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FrameSize {
  readonly width: number;
  readonly height: number;
}

/** log2 of the horizontal and vertical chroma subsampling factors. */
export interface ChromaShift {
  readonly h: number;
  readonly v: number;
}

export const WHOLE_FRAME: Region = { x: 0, y: 0, w: 1, h: 1 };

const UNORM24_MAX = 0xffffff;
const UNORM24_INV_MAX = Math.fround(1 / UNORM24_MAX);

/** Quantize a fraction to 24 bits and back, as Auto-Editor does when it packs the region. */
function quantizeUnorm24(value: number): number {
  const clamped = Math.max(0, Math.min(1, Math.fround(value)));
  return Math.fround(roundHalfAwayFromZero(clamped * UNORM24_MAX) * UNORM24_INV_MAX);
}

/** Validate a region the way Auto-Editor's `motion` method does. */
export function parseRegion(region: Region): Region {
  for (const [name, value] of Object.entries(region)) {
    if (!(value >= 0 && value <= 1)) throw new Error(`motion: ${name} must be in range [0, 1]`);
  }
  if (!(region.w > 0 && region.h > 0)) throw new Error('motion: w and h must be greater than 0');
  return region;
}

/**
 * Chroma subsampling of a pixel format, from its FFmpeg name (as ffprobe's `pix_fmt` prints it).
 * Covers the planar and semi-planar YUV families; everything else (RGB, gray, packed formats)
 * has no subsampling for this purpose.
 */
export function chromaShift(pixFmt: string): ChromaShift {
  const name = pixFmt.toLowerCase();
  if (/^(yuva?j?420|nv12|nv21|nv16|p01|p21)/.test(name)) {
    return name.startsWith('nv16') ? { h: 1, v: 0 } : { h: 1, v: 1 };
  }
  if (/^yuva?j?422|^yuyv|^uyvy|^yvyu/.test(name)) return { h: 1, v: 0 };
  if (/^yuva?j?440/.test(name)) return { h: 0, v: 1 };
  if (/^yuva?j?411|^uyyvyy/.test(name)) return { h: 2, v: 0 };
  if (/^yuva?j?410/.test(name)) return { h: 2, v: 2 };
  return { h: 0, v: 0 };
}

/**
 * The crop rectangle for a region, or `undefined` for the whole frame. Port of the geometry in
 * Auto-Editor's `motionness`: the region is quantized to 24 bits, scaled with float32 arithmetic,
 * rounded, clamped into the frame, and snapped down to the chroma subsampling grid so chroma stays
 * lined up with luma.
 */
export function regionToCrop(
  frame: FrameSize,
  region: Region,
  shift: ChromaShift,
): CropRect | undefined {
  const { x, y, w, h } = parseRegion(region);
  const qx = quantizeUnorm24(x);
  const qy = quantizeUnorm24(y);
  const qw = quantizeUnorm24(w);
  const qh = quantizeUnorm24(h);
  if (qx === 0 && qy === 0 && qw === 1 && qh === 1) return undefined;

  const hmask = ~((1 << shift.h) - 1);
  const vmask = ~((1 << shift.v) - 1);
  const width = Math.max(1, roundHalfAwayFromZero(Math.fround(frame.width * qw)));
  const height = Math.max(1, roundHalfAwayFromZero(Math.fround(frame.height * qh)));
  const left = Math.min(
    Math.max(roundHalfAwayFromZero(Math.fround(frame.width * qx)), 0),
    frame.width - width,
  );
  const top = Math.min(
    Math.max(roundHalfAwayFromZero(Math.fround(frame.height * qy)), 0),
    frame.height - height,
  );
  return {
    x: left & hmask,
    y: top & vmask,
    width: Math.max(width & hmask, 1),
    height: Math.max(height & vmask, 1),
  };
}
