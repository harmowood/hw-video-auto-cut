import { buildAudioCutGraph } from '../adapters/ffmpeg-audio-filter.js';
import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { speedSegments, validateIntervals } from '../report/report.js';

export interface RenderGraphOptions {
  readonly totalFrames: number;
  readonly audio?: {
    readonly index: number;
    readonly offsetSeconds: number;
    readonly sampleRate: number;
  };
  readonly fadeSeconds?: number;
  /** Show every Nth frame of the parts that are not kept instead of cutting them. */
  readonly removedSpeed?: number;
  /** Silence those parts instead of speeding up their sound. */
  readonly muteRemoved?: boolean;
  /** Label of the video input in the filter graph (default `[0:v:0]`). */
  readonly videoInput?: string;
}

/**
 * Build separate normalized, trimmed segments and concatenate them on a zero-based timeline: the
 * kept intervals, and with `removedSpeed` also the parts between them, sped up.
 */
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
  if (options.muteRemoved === true && options.removedSpeed === undefined)
    throw new Error('Muting the removed parts needs a fast-forward speed');
  const fastForward =
    options.removedSpeed === undefined
      ? undefined
      : speedSegments(intervals, options.totalFrames, options.removedSpeed);
  const segments = fastForward ?? intervals.map((source) => ({ source, frameStep: 1 }));
  if (segments.length === 0) throw new Error('No kept intervals; no video will be written');
  const n = segments.length;
  const parts = [
    `${options.videoInput ?? '[0:v:0]'}setpts=PTS-STARTPTS,split=${String(n)}${segments.map((_, i) => `[vi${String(i)}]`).join('')}`,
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
      `[0:a:${String(audio.index)}]asetpts=PTS-STARTPTS${alignment},asetpts=PTS-STARTPTS,apad,asplit=${String(n)}${segments.map((_, i) => `[ai${String(i)}]`).join('')}`,
    );
  }
  let outputStart = 0;
  segments.forEach(({ source: { start, end }, frameStep }, i) => {
    const id = String(i);
    const outputFrames = Math.ceil((end - start) / frameStep);
    const select = frameStep === 1 ? '' : `,select='not(mod(n,${String(frameStep)}))'`;
    parts.push(
      `[vi${id}]trim=start_frame=${String(start)}:end_frame=${String(end)}${select},setpts=PTS-STARTPTS[v${id}]`,
    );
    if (audio !== undefined) {
      const cut = buildAudioCutGraph(
        [{ start, end, outputFrames, muted: frameStep !== 1 && options.muteRemoved === true }],
        timebase,
        {
          input: `[ai${id}]`,
          output: `[a${id}]`,
          totalFrames: options.totalFrames,
          sampleRate: audio.sampleRate,
          outputStart,
          ...(options.fadeSeconds === undefined ? {} : { fadeSeconds: options.fadeSeconds }),
        },
      );
      if (cut === undefined) throw new Error('Missing audio segment');
      parts.push(cut.graph);
    }
    outputStart += outputFrames;
  });
  const labels = (name: string) => segments.map((_, i) => `[${name}${String(i)}]`).join('');
  // Join video and audio separately. A joint concat pads the shorter stream at every cut, so
  // rounded video timestamps (1 ms in MKV) would delay the audio a little more with each one.
  parts.push(
    `${labels('v')}concat=n=${String(n)}:v=1:a=0,settb=${String(timebase.den)}/${String(timebase.num)},setpts=N[vout]`,
  );
  if (audio !== undefined) parts.push(`${labels('a')}concat=n=${String(n)}:v=0:a=1[aout]`);
  return {
    graph: parts.join(';'),
    outputFrames: outputStart,
    ...(fastForward === undefined ? {} : { speedSegments: fastForward }),
  };
}
