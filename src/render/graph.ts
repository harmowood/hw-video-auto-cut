import { buildAudioCutGraph } from '../adapters/ffmpeg-audio-filter.js';
import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { validateIntervals } from '../report/report.js';

export interface RenderGraphOptions {
  readonly totalFrames: number;
  readonly audio?: {
    readonly index: number;
    readonly offsetSeconds: number;
    readonly sampleRate: number;
  };
  readonly fadeSeconds?: number;
  /** Label of the video input in the filter graph (default `[0:v:0]`). */
  readonly videoInput?: string;
}

/** Build separate normalized, trimmed segments and concatenate them on a zero-based timeline. */
export function buildRenderGraph(
  intervals: readonly Interval[],
  timebase: Rational,
  options: RenderGraphOptions,
) {
  if (!Number.isSafeInteger(options.totalFrames) || options.totalFrames <= 0)
    throw new Error('Invalid total frames');
  if (
    !Number.isSafeInteger(timebase.num) ||
    !Number.isSafeInteger(timebase.den) ||
    timebase.num <= 0 ||
    timebase.den <= 0
  )
    throw new Error('Invalid timebase');
  validateIntervals(intervals, options.totalFrames);
  if (intervals.length === 0) throw new Error('No kept intervals; no video will be written');
  const n = intervals.length;
  const parts = [
    `${options.videoInput ?? '[0:v:0]'}setpts=PTS-STARTPTS,split=${String(n)}${intervals.map((_, i) => `[vi${String(i)}]`).join('')}`,
  ];
  const { audio } = options;
  if (audio !== undefined) {
    if (
      !Number.isSafeInteger(audio.index) ||
      audio.index < 0 ||
      !Number.isSafeInteger(audio.sampleRate) ||
      audio.sampleRate <= 0 ||
      !Number.isFinite(audio.offsetSeconds)
    )
      throw new Error('Invalid audio selection');
    const offset = Math.round(audio.offsetSeconds * audio.sampleRate);
    const alignment =
      offset > 0
        ? `,adelay=${String(offset)}S:all=1`
        : offset < 0
          ? `,atrim=start_sample=${String(-offset)}`
          : '';
    parts.push(
      `[0:a:${String(audio.index)}]asetpts=PTS-STARTPTS${alignment},asetpts=PTS-STARTPTS,apad,asplit=${String(n)}${intervals.map((_, i) => `[ai${String(i)}]`).join('')}`,
    );
  }
  let outputStart = 0;
  intervals.forEach(({ start, end }, i) => {
    const id = String(i);
    parts.push(
      `[vi${id}]trim=start_frame=${String(start)}:end_frame=${String(end)},setpts=PTS-STARTPTS[v${id}]`,
    );
    if (audio !== undefined) {
      const cut = buildAudioCutGraph([{ start, end }], timebase, {
        input: `[ai${id}]`,
        output: `[a${id}]`,
        totalFrames: options.totalFrames,
        sampleRate: audio.sampleRate,
        outputStart,
        ...(options.fadeSeconds === undefined ? {} : { fadeSeconds: options.fadeSeconds }),
      });
      if (cut === undefined) throw new Error('Missing audio segment');
      parts.push(cut.graph);
    }
    outputStart += end - start;
  });
  const labels = (name: string) => intervals.map((_, i) => `[${name}${String(i)}]`).join('');
  // Join video and audio separately. A joint concat pads the shorter stream at every cut, so
  // rounded video timestamps (1 ms in MKV) would delay the audio a little more with each one.
  parts.push(
    `${labels('v')}concat=n=${String(n)}:v=1:a=0,settb=${String(timebase.den)}/${String(timebase.num)},setpts=N[vout]`,
  );
  if (audio !== undefined) parts.push(`${labels('a')}concat=n=${String(n)}:v=0:a=1[aout]`);
  return {
    graph: parts.join(';'),
    keptFrames: outputStart,
  };
}
