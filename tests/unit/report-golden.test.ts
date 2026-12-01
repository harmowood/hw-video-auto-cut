import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyMargin } from '../../src/core/margin.js';
import { levelsToMask, orMasks } from '../../src/core/mask.js';
import { maskToIntervals } from '../../src/core/intervals.js';
import { smooth } from '../../src/core/smoothing.js';
import { parseRational } from '../../src/core/timebase.js';
import { durationToFrames, parseDuration, parseThreshold } from '../../src/core/units.js';
import { buildReport } from '../../src/report/report.js';

/**
 * Builds a report for each recorded Auto-Editor case and checks the invariants a consumer relies
 * on: the kept and removed frames add up to the input, the segments do not touch or overlap, and
 * the output times of the kept segments are contiguous.
 */
interface Golden {
  case: string;
  options: string[];
  timebase: string;
  levels: Record<string, number[]>;
  keptIntervals: [number, number][];
}

const dir = join(import.meta.dirname, '..', 'golden');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

function frames(text: string, fps: number): number {
  return durationToFrames(parseDuration(text), fps);
}

function option(options: string[], name: string, fallback: string): [string, string] {
  const i = options.indexOf(name);
  const value = i >= 0 ? (options[i + 1] ?? fallback) : fallback;
  const [first, second] = value.split(',');
  return [first ?? fallback, second ?? first ?? fallback];
}

describe('reports built from the Auto-Editor golden cases', () => {
  for (const file of files) {
    const golden = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Golden;
    it(golden.case, () => {
      const timebase = parseRational(golden.timebase);
      if (timebase === undefined) throw new Error('bad timebase');
      const fps = timebase.num / timebase.den;
      const masks = Object.entries(golden.levels).map(([method, levels]) =>
        levelsToMask(levels, parseThreshold(method === 'audio' ? '0.04' : '0.02')),
      );
      const totalFrames = Math.max(...masks.map((m) => m.length));
      const [marginStart, marginEnd] = option(golden.options, '--margin', '0.2s');
      const [minCut, minClip] = option(golden.options, '--smooth', '0.2s,0.1s');
      const kept = maskToIntervals(
        smooth(
          applyMargin(orMasks(...masks), frames(marginStart, fps), frames(marginEnd, fps)),
          frames(minCut, fps),
          frames(minClip, fps),
        ),
      );

      const report = buildReport({
        tool: { name: 'hwvac', version: '0.0.0' },
        path: golden.case,
        totalFrames,
        timebase,
        mode: { requested: 'golden', used: Object.keys(golden.levels).join('+') },
        settings: {},
        kept,
      });

      expect(report.summary.kept_frames + report.summary.removed_frames).toBe(totalFrames);
      // Every frame is in exactly one segment, in order.
      const all = [...report.kept, ...report.removed].sort((a, b) => a.start_frame - b.start_frame);
      let cursor = 0;
      for (const segment of all) {
        expect(segment.start_frame).toBe(cursor);
        cursor = segment.end_frame;
      }
      expect(cursor).toBe(totalFrames);
      // Output times are contiguous from 0.
      let output = 0;
      for (const segment of report.kept) {
        expect(segment.output_start_frame).toBe(output);
        output = segment.output_end_frame;
      }
      expect(output).toBe(report.summary.kept_frames);
      // The kept segments are the ones Auto-Editor produced.
      expect(report.kept.map((k) => [k.start_frame, k.end_frame])).toEqual(golden.keptIntervals);
    });
  }
});
