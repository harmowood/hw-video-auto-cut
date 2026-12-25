import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { speedSegments } from '../report/report.js';

/** Keep selected intervals at full speed and sample every Nth frame of the remainder. */
export function buildFastForwardGraph(
  kept: readonly Interval[],
  totalFrames: number,
  rate: Rational,
  speed: number,
  videoInput = '[0:v:0]',
) {
  if (
    !Number.isSafeInteger(totalFrames) ||
    totalFrames <= 0 ||
    !Number.isSafeInteger(rate.num) ||
    !Number.isSafeInteger(rate.den) ||
    rate.num <= 0 ||
    rate.den <= 0
  )
    throw new Error('Invalid fast-forward timeline');
  const segments = speedSegments(kept, totalFrames, speed);
  const outputFrames = segments.at(-1)?.output.end ?? 0;

  const ids = segments.map((_, index) => String(index));
  const split = `${videoInput}split=${String(ids.length)}${ids.map((id) => `[in${id}]`).join('')}`;
  const branches = segments.map(({ source, frameStep }, i) => {
    const select = frameStep === 1 ? '' : `,select='not(mod(n,${String(frameStep)}))'`;
    return `[in${String(i)}]trim=start_frame=${String(source.start)}:end_frame=${String(source.end)}${select},setpts=PTS-STARTPTS[part${String(i)}]`;
  });
  const concat = `${ids.map((id) => `[part${id}]`).join('')}concat=n=${String(ids.length)}:v=1:a=0,settb=${String(rate.den)}/${String(rate.num)},setpts=N[vout]`;
  return { graph: [split, ...branches, concat].join(';'), outputFrames, segments };
}
