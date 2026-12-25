import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Peak level in dB of each of the first `count` audio tracks, `-Infinity` for digital silence.
 * Unlike the track list, this decides whether sound may be left out, so every sample of every
 * channel counts: no mixing to mono, resampling or cutting to a common length.
 */
export async function measureAudioPeaks(
  file: string,
  count: number,
  options: { readonly ffmpeg?: string; readonly signal?: AbortSignal } = {},
): Promise<number[]> {
  const { ffmpeg = 'ffmpeg', signal } = options;
  const tracks = Array.from({ length: count }, (_, index) => String(index));
  const { stderr } = await execFileAsync(
    ffmpeg,
    [
      ...['-hide_banner', '-nostats', '-nostdin', '-i', file],
      // The name of each filter tells its lines in the log apart.
      ...tracks.flatMap((track) => [
        '-map',
        `0:a:${track}`,
        `-filter:a:${track}`,
        `astats@t${track}=measure_perchannel=none:measure_overall=Peak_level`,
      ]),
      ...['-f', 'null', '-'],
    ],
    {
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      ...(signal === undefined ? {} : { signal }),
    },
  );
  return tracks.map((track) => {
    const line = new RegExp(`^\\[astats@t${track} @ [^\\]]*\\] Peak level dB: (\\S+)`, 'm');
    const text = line.exec(stderr)?.[1];
    const peak = text === '-inf' ? -Infinity : Number(text ?? 'NaN');
    if (Number.isNaN(peak)) throw new Error(`Cannot measure the sound of audio track ${track}`);
    return peak;
  });
}
