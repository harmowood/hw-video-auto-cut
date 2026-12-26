import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';

export interface AudioSegment extends Interval {
  /**
   * Play the segment faster, with unchanged pitch, so that it takes this many timebase frames
   * (default: its own length). Needs `sampleRate`.
   */
  readonly outputFrames?: number;
  /** Replace the sound with silence of the same length as the output. Needs `sampleRate`. */
  readonly muted?: boolean;
}

export interface AudioCutOptions {
  /**
   * Length of the fade at each cut, in seconds (default 0.01 = 10 ms; 0 turns the fades off). It is
   * limited to half of a segment so the fade-in and fade-out never overlap.
   */
  readonly fadeSeconds?: number;
  /** Length of the source in timebase frames. A segment that ends there gets no fade-out. */
  readonly totalFrames?: number;
  /**
   * Sample rate of the audio. When set, every segment gets an exact sample count taken from its
   * position in the joined output, so rounding to whole samples never adds up over many cuts. The
   * input must then be long enough for every segment (for example through `apad`).
   */
  readonly sampleRate?: number;
  /** Output frame at which the first interval starts, for `sampleRate` (default 0). */
  readonly outputStart?: number;
  /** Label of the audio input in the filter graph (default `[0:a:0]`). */
  readonly input?: string;
  /** Label of the resulting audio stream (default `[aout]`). */
  readonly output?: string;
}

export interface AudioCutGraph {
  /** A `-filter_complex` fragment that keeps only the intervals and joins them. */
  readonly graph: string;
  /** Label to pass to `-map`. */
  readonly output: string;
  /** Total length of the output, in timebase frames. */
  readonly keptFrames: number;
}

export const DEFAULT_FADE_SECONDS = 0.01;

/** Exact seconds of a frame index (`frame × den / num`) with nanosecond precision, no exponent. */
export function frameSeconds(frame: number, timebase: Rational): string {
  const text = ((frame * timebase.den) / timebase.num).toFixed(9);
  return text.replace(/\.?0+$/, '') || '0';
}

/** Speed up without changing the pitch. One atempo step above 2 would skip samples, so chain them. */
function tempoFilters(tempo: number): string[] {
  const filters: string[] = [];
  let rest = tempo;
  for (; rest > 2; rest /= 2) filters.push('atempo=2');
  if (rest > 1) filters.push(`atempo=${rest.toFixed(9)}`);
  return filters;
}

/**
 * Builds the audio part of the cut: for every kept interval a trimmed copy of the audio with a short
 * fade-in at its start and fade-out at its end, joined with `concat`. The fades remove the click
 * that appears when two waveforms that do not meet at zero are joined. A fade is left out where
 * the interval touches the beginning or the end of the source, because nothing was cut there.
 *
 * Returns `undefined` when there are no intervals (nothing to keep). Pass an input without an
 * audio track only if you skip this step: it has nothing to process.
 */
export function buildAudioCutGraph(
  intervals: readonly AudioSegment[],
  timebase: Rational,
  options: AudioCutOptions = {},
): AudioCutGraph | undefined {
  const {
    fadeSeconds = DEFAULT_FADE_SECONDS,
    totalFrames,
    sampleRate,
    outputStart = 0,
    input = '[0:a:0]',
    output = '[aout]',
  } = options;
  if (!(fadeSeconds >= 0) || !Number.isFinite(fadeSeconds)) {
    throw new Error(
      `The fade length must be a number of seconds of at least 0: ${String(fadeSeconds)}`,
    );
  }
  if (intervals.length === 0) return undefined;

  const fps = timebase.num / timebase.den;
  const outputSample = (frame: number, rate: number) =>
    Math.round(((outputStart + frame) * timebase.den * rate) / timebase.num);
  const parts: string[] = [];
  const labels: string[] = [];
  let keptFrames = 0;
  intervals.forEach(({ start, end, outputFrames = end - start, muted = false }, i) => {
    if (!(end > start))
      throw new Error(`Empty or reversed interval: [${String(start)}, ${String(end)})`);
    if (!Number.isSafeInteger(outputFrames) || outputFrames <= 0 || outputFrames > end - start)
      throw new Error(`Invalid output length: ${String(outputFrames)}`);
    const retimed = outputFrames !== end - start;
    if ((retimed || muted) && sampleRate === undefined)
      throw new Error('Changing the speed or muting needs the sample rate');
    const joinedStart = keptFrames;
    keptFrames += outputFrames;
    const duration = outputFrames / fps;
    const fade = Math.min(fadeSeconds, duration / 2);
    const from = `atrim=start=${frameSeconds(start, timebase)}`;
    const filters =
      sampleRate === undefined
        ? [`${from}:end=${frameSeconds(end, timebase)}`, 'asetpts=PTS-STARTPTS']
        : [
            from,
            'asetpts=PTS-STARTPTS',
            ...(retimed && !muted
              ? [
                  `atrim=end=${frameSeconds(end - start, timebase)}`,
                  ...tempoFilters((end - start) / outputFrames),
                  'apad',
                ]
              : []),
            `atrim=end_sample=${String(outputSample(keptFrames, sampleRate) - outputSample(joinedStart, sampleRate))}`,
          ];
    if (muted) filters.push('volume=0');
    if (!muted && fade > 0 && start > 0) filters.push(`afade=t=in:st=0:d=${fade.toFixed(6)}`);
    if (!muted && fade > 0 && (totalFrames === undefined || end < totalFrames)) {
      filters.push(`afade=t=out:st=${(duration - fade).toFixed(6)}:d=${fade.toFixed(6)}`);
    }
    const label = `[ac${String(i)}]`;
    labels.push(label);
    parts.push(`${input}${filters.join(',')}${label}`);
  });

  if (labels.length === 1) {
    // Name the single segment's output directly instead of concatenating one stream.
    const only = parts[0] ?? '';
    return { graph: only.replace(/\[ac0\]$/, output), output, keptFrames };
  }
  parts.push(`${labels.join('')}concat=n=${String(labels.length)}:v=0:a=1${output}`);
  return { graph: parts.join(';'), output, keptFrames };
}
