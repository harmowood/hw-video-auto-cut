import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { complement, validateIntervals } from '../report/report.js';

export interface SpeedSegment {
  readonly source: Interval;
  readonly output: Interval;
  readonly frameStep: number;
}

/** Keep selected intervals at full speed and sample every Nth frame of the remainder. */
export function buildFastForwardGraph(
  kept: readonly Interval[],
  totalFrames: number,
  rate: Rational,
  speed: number,
  videoInput = '[0:v:0]',
) {
  if (!Number.isSafeInteger(speed) || speed < 2 || speed > 64)
    throw new Error('Fast-forward speed must be an integer from 2 to 64');
  if (
    !Number.isSafeInteger(totalFrames) ||
    totalFrames <= 0 ||
    !Number.isSafeInteger(rate.num) ||
    !Number.isSafeInteger(rate.den) ||
    rate.num <= 0 ||
    rate.den <= 0
  )
    throw new Error('Invalid fast-forward timeline');
  validateIntervals(kept, totalFrames);
  const timeline = [
    ...kept.map((source) => ({ source, frameStep: 1 })),
    ...complement(kept, totalFrames).map((source) => ({ source, frameStep: speed })),
  ].sort((a, b) => a.source.start - b.source.start);
  let outputFrames = 0;
  const segments: SpeedSegment[] = timeline.map(({ source, frameStep }) => {
    const start = outputFrames;
    outputFrames += Math.ceil((source.end - source.start) / frameStep);
    return { source, frameStep, output: { start, end: outputFrames } };
  });

  const ids = segments.map((_, index) => String(index));
  const split = `${videoInput}split=${String(ids.length)}${ids.map((id) => `[in${id}]`).join('')}`;
  const branches = segments.map(({ source, frameStep }, i) => {
    const select = frameStep === 1 ? '' : `,select='not(mod(n,${String(frameStep)}))'`;
    return `[in${String(i)}]trim=start_frame=${String(source.start)}:end_frame=${String(source.end)}${select},setpts=PTS-STARTPTS[part${String(i)}]`;
  });
  const concat = `${ids.map((id) => `[part${id}]`).join('')}concat=n=${String(ids.length)}:v=1:a=0,settb=${String(rate.den)}/${String(rate.num)},setpts=N[vout]`;
  return { graph: [split, ...branches, concat].join(';'), outputFrames, segments };
}
