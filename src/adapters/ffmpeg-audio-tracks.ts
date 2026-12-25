import { spawn } from 'node:child_process';
import { toUnorm16 } from '../core/units.js';
import type { AudioStreamInfo } from './ffprobe.js';

const SAMPLE_RATE = 16000;
/** Loudness is judged per 1/30 second, about one video frame, like the audio detection. */
const WINDOWS_PER_SECOND = 30;

export interface AudioTrackLevel {
  readonly index: number;
  /** Highest level, as the Unorm16 value that thresholds are compared with. */
  readonly peak: number;
  /** Share of the time (0 to 1) at or above the threshold. */
  readonly activeRatio: number;
  /** First earlier track with exactly the same measured samples. */
  readonly sameAs?: number;
}

export interface AudioTrackLevelOptions {
  readonly ffmpeg?: string;
  /** Unorm16 audio threshold. */
  readonly threshold: number;
  /** Shorter tracks are padded with silence up to this length. */
  readonly durationSeconds?: number;
  readonly signal?: AbortSignal;
}

/**
 * Measure every audio track in one decoding pass. Tracks are mixed to mono at 16 kHz to keep this
 * cheap, so the values are a guide for choosing a track rather than the levels used for detection.
 */
export async function measureAudioTracks(
  file: string,
  tracks: readonly AudioStreamInfo[],
  options: AudioTrackLevelOptions,
): Promise<AudioTrackLevel[]> {
  const { ffmpeg = 'ffmpeg', threshold, durationSeconds, signal } = options;
  if (tracks.length === 0) return [];
  // Without a known length nothing says how far to pad, so read the tracks one by one.
  if (durationSeconds === undefined && tracks.length > 1) {
    const levels: AudioTrackLevel[] = [];
    for (const track of tracks) levels.push(...(await measureAudioTracks(file, [track], options)));
    return levels;
  }
  const count = tracks.length;
  // amerge stops at the shortest input, so pad each one and end at the length of the file.
  const pad =
    durationSeconds === undefined
      ? ''
      : `,apad=whole_len=${String(Math.ceil(durationSeconds * SAMPLE_RATE))}`;
  const firstStart = Math.min(...tracks.map(({ startTime }) => startTime));
  const graph = [
    ...tracks.map(
      ({ index, startTime }, i) =>
        `[0:a:${String(index)}]aresample=${String(SAMPLE_RATE)},aformat=sample_fmts=s16:channel_layouts=mono,asetpts=N/SR/TB,adelay=${String(Math.round((startTime - firstStart) * SAMPLE_RATE))}S:all=1${pad}[t${String(i)}]`,
    ),
    count === 1
      ? '[t0]anull[out]'
      : `${tracks.map((_, i) => `[t${String(i)}]`).join('')}amerge=inputs=${String(count)}[out]`,
  ].join(';');
  const args = ['-v', 'error', '-nostdin', '-vn', '-sn', '-dn', '-i', file];
  args.push('-filter_complex', graph, '-map', '[out]', '-f', 's16le', '-c:a', 'pcm_s16le');
  args.push('pipe:1');

  signal?.throwIfAborted();
  const windowFrames = Math.round(SAMPLE_RATE / WINDOWS_PER_SECOND);
  const windowBytes = windowFrames * count * 2;
  const peaks = new Array<number>(count).fill(0);
  const active = new Array<number>(count).fill(0);
  // same[i] holds the earlier tracks that have matched track i so far.
  const same = tracks.map((_, i) => Array.from({ length: i }, (__, j) => j));
  let totalFrames = 0;
  // Copied here window by window, because pipe chunks need not be aligned to 16 bits.
  const samples = new Int16Array(windowFrames * count);
  const sampleBytes = new Uint8Array(samples.buffer);
  const readWindow = (bytes: Uint8Array): void => {
    sampleBytes.set(bytes);
    const frames = Math.floor(bytes.length / 2 / count);
    const length = frames * count;
    for (let i = 0; i < count; i++) {
      let highest = 0;
      for (let k = i; k < length; k += count)
        highest = Math.max(highest, Math.abs(samples[k] ?? 0));
      const level = toUnorm16(Math.min(highest / 32767, 1));
      peaks[i] = Math.max(peaks[i] ?? 0, level);
      if (level >= threshold) active[i] = (active[i] ?? 0) + frames;
      same[i] = (same[i] ?? []).filter((j) => {
        for (let k = 0; k < length; k += count) if (samples[k + i] !== samples[k + j]) return false;
        return true;
      });
    }
    totalFrames += frames;
  };

  const child = spawn(ffmpeg, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    ...(signal === undefined ? {} : { signal }),
  });
  let errorText = '';
  let pending: Buffer = Buffer.alloc(0);
  child.stderr.on('data', (chunk: Buffer) => {
    errorText = (errorText + chunk.toString('utf8')).slice(-1000);
  });
  child.stdout.on('data', (chunk: Buffer) => {
    pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
    let offset = 0;
    for (; offset + windowBytes <= pending.length; offset += windowBytes)
      readWindow(pending.subarray(offset, offset + windowBytes));
    pending = pending.subarray(offset);
  });
  await new Promise<void>((resolve, reject) => {
    // Wait for close even after an abort, so the process is gone when this returns.
    let error: Error | undefined;
    child.on('error', (value) => {
      error = value;
    });
    child.on('close', (code) => {
      if (error !== undefined) reject(error);
      else if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${String(code)}: ${errorText}`));
    });
  });
  if (pending.length >= count * 2) readWindow(pending);
  return tracks.map(({ index }, i) => {
    const [first] = same[i] ?? [];
    const twin = first === undefined ? undefined : tracks[first]?.index;
    return {
      index,
      peak: peaks[i] ?? 0,
      activeRatio: totalFrames === 0 ? 0 : (active[i] ?? 0) / totalFrames,
      ...(twin === undefined ? {} : { sameAs: twin }),
    };
  });
}
