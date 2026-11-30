import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskToIntervals } from '../../src/core/intervals.js';
import { applyMargin } from '../../src/core/margin.js';
import { levelsToMask, orMasks } from '../../src/core/mask.js';
import { smooth } from '../../src/core/smoothing.js';
import { parseRational, rationalToFloat } from '../../src/core/timebase.js';
import { durationToFrames, parseDuration, parseThreshold } from '../../src/core/units.js';

/**
 * Golden data produced by Auto-Editor 31.11.0 (see tests/golden/README.md): per-frame levels and
 * the final kept intervals. This test feeds the reference levels through our own threshold,
 * margin, smoothing, and interval code and expects the reference intervals.
 */
interface Golden {
  case: string;
  options: string[];
  timebase: string;
  levels: Record<string, number[]>;
  keptIntervals: [number, number][];
}

const THRESHOLDS: Record<string, string> = { audio: '0.04', motion: '0.02' };

function option(options: string[], name: string, fallback: string): [string, string] {
  const i = options.indexOf(name);
  const value = i >= 0 ? (options[i + 1] ?? fallback) : fallback;
  const [first, second] = value.split(',');
  return [first ?? fallback, second ?? first ?? fallback];
}

const dir = join(import.meta.dirname, '..', 'golden');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('reference (Auto-Editor 31.11.0) golden data', () => {
  it('has golden files', () => {
    expect(files.length).toBeGreaterThanOrEqual(7);
  });

  for (const file of files) {
    const golden = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Golden;
    it(golden.case, () => {
      const rate = parseRational(golden.timebase);
      if (rate === undefined) throw new Error(`bad timebase ${golden.timebase}`);
      const fps = rationalToFloat(rate);
      const frames = (text: string): number => durationToFrames(parseDuration(text), fps);
      const [marginStart, marginEnd] = option(golden.options, '--margin', '0.2s');
      const [minCut, minClip] = option(golden.options, '--smooth', '0.2s,0.1s');

      const masks = Object.entries(golden.levels).map(([method, levels]) =>
        levelsToMask(levels, parseThreshold(THRESHOLDS[method] ?? '0.04')),
      );
      const kept = smooth(
        applyMargin(orMasks(...masks), frames(marginStart), frames(marginEnd)),
        frames(minCut),
        frames(minClip),
      );
      const intervals = maskToIntervals(kept).map(({ start, end }) => [start, end]);
      expect(intervals).toEqual(golden.keptIntervals);
    });
  }
});
