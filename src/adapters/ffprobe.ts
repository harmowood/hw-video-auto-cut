import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import { createInterface } from 'node:readline';
import { roundHalfAwayFromZero } from '../core/units.js';
import { parseRational, type Rational } from '../core/timebase.js';
import { runCapture } from './process.js';

export interface VideoStreamInfo {
  readonly codec?: string;
  readonly colorTransfer?: string;
  readonly sampleAspectRatio?: string;
  /** Index among the video streams (the `n` of `-map 0:v:n`). */
  readonly index: number;
  readonly avgFrameRate: Rational | undefined;
  readonly startTime: number;
  /** Picture size in pixels (0 when ffprobe does not report it). */
  readonly width: number;
  readonly height: number;
  /** FFmpeg pixel format name such as `yuv420p` (empty when unknown). */
  readonly pixFmt: string;
}

export interface AudioStreamInfo {
  readonly codec?: string;
  /** Index among the audio streams (the `n` of `-map 0:a:n`). */
  readonly index: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly startTime: number;
  /** Track name stored in the file, when it has one. */
  readonly title?: string;
}

export interface MediaInfo {
  readonly videos: readonly VideoStreamInfo[];
  readonly audios: readonly AudioStreamInfo[];
  readonly startTime?: number;
  readonly durationSeconds: number | undefined;
}

interface ProbeStream {
  codec_name?: string;
  color_transfer?: string;
  sample_aspect_ratio?: string;
  codec_type?: string;
  avg_frame_rate?: string;
  start_time?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_rate?: string;
  channels?: number;
  tags?: { title?: string };
}

interface ProbeOutput {
  streams?: ProbeStream[];
  format?: { duration?: string; start_time?: string };
}

function numberOr(text: string | undefined, fallback: number): number {
  const value = Number(text);
  return text !== undefined && Number.isFinite(value) ? value : fallback;
}

/** Read stream information with ffprobe's JSON output. */
export async function probeMedia(file: string, ffprobe = 'ffprobe'): Promise<MediaInfo> {
  const out = await runCapture(ffprobe, [
    '-v',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    file,
  ]);
  const data = JSON.parse(out) as ProbeOutput;
  const videos: VideoStreamInfo[] = [];
  const audios: AudioStreamInfo[] = [];
  for (const stream of data.streams ?? []) {
    if (stream.codec_type === 'video') {
      videos.push({
        index: videos.length,
        ...(stream.codec_name === undefined ? {} : { codec: stream.codec_name }),
        ...(stream.color_transfer === undefined ? {} : { colorTransfer: stream.color_transfer }),
        ...(stream.sample_aspect_ratio === undefined
          ? {}
          : { sampleAspectRatio: stream.sample_aspect_ratio }),
        avgFrameRate: parseRational(stream.avg_frame_rate ?? ''),
        startTime: numberOr(stream.start_time, 0),
        width: stream.width ?? 0,
        height: stream.height ?? 0,
        pixFmt: stream.pix_fmt ?? '',
      });
    } else if (stream.codec_type === 'audio') {
      audios.push({
        index: audios.length,
        ...(stream.codec_name === undefined ? {} : { codec: stream.codec_name }),
        sampleRate: numberOr(stream.sample_rate, 0),
        channels: stream.channels ?? 0,
        startTime: numberOr(stream.start_time, 0),
        ...(stream.tags?.title === undefined ? {} : { title: stream.tags.title }),
      });
    }
  }
  const duration = Number(data.format?.duration);
  return {
    videos,
    audios,
    startTime: numberOr(data.format?.start_time, 0),
    durationSeconds: Number.isFinite(duration) ? duration : undefined,
  };
}

export interface VideoTiming {
  /** Extent in timebase frames, including skipped ones. */
  readonly frameCount: number;
  /** Every timebase frame exists, at its expected time. */
  readonly constantFrameRate: boolean;
  /** Every frame is at a timebase position, although some positions may have no frame. */
  readonly onFrameGrid: boolean;
  /** Timebase positions without a frame of their own (the previous frame stays on screen). */
  readonly missingFrames: number;
}

/**
 * Timebase-frame extent of the selected video, using decoded timestamps rather than container
 * duration (which may include longer audio). This decodes the whole video, so the latest result is
 * kept: cutting needs the same source once for the analysis and once for rendering.
 */
export async function probeVideoTiming(
  file: string,
  fps: number,
  startSeconds: number,
  ffprobe = 'ffprobe',
): Promise<VideoTiming> {
  const currentKey = async (): Promise<string> => {
    const { dev, ino, size, mtimeNs, ctimeNs } = await stat(file, { bigint: true });
    const identity = [resolvePath(file), dev, ino, size, mtimeNs, ctimeNs];
    return [...identity, fps, startSeconds, ffprobe].join('\0');
  };
  const key = await currentKey();
  if (latestTiming?.key === key) return latestTiming.timing;
  const timing = await decodeVideoTiming(file, fps, startSeconds, ffprobe);
  // A file that changed during the decode may not match either state, so do not keep its result.
  if ((await currentKey()) === key) latestTiming = { key, timing };
  return timing;
}

let latestTiming: { readonly key: string; readonly timing: VideoTiming } | undefined;

/** Stream the output to keep memory bounded for long clips. */
async function decodeVideoTiming(
  file: string,
  fps: number,
  startSeconds: number,
  ffprobe: string,
): Promise<VideoTiming> {
  const child = spawn(
    ffprobe,
    [
      '-v',
      'error',
      // ffprobe decodes with one thread by default; 0 uses every core.
      '-threads',
      '0',
      '-select_streams',
      'v:0',
      '-show_frames',
      '-show_entries',
      'frame=best_effort_timestamp_time',
      '-of',
      'csv=p=0',
      file,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  const lines = createInterface({ input: child.stdout });
  let count = 0;
  let decoded = 0;
  let constantFrameRate = true;
  let onFrameGrid = true;
  let previousIndex = -1;
  let invalid = false;
  let errorText = '';
  lines.on('line', (line) => {
    // CSV may append side-data columns to a frame timestamp, or emit blank side-data lines.
    if (line.trim() === '') return;
    const timestamp = Number(line.split(',')[0]);
    if (!Number.isFinite(timestamp)) {
      invalid = true;
      return;
    }
    if (Math.abs((timestamp - startSeconds) * fps - decoded) > 0.1) constantFrameRate = false;
    decoded++;
    const position = (timestamp - startSeconds) * fps;
    const index = roundHalfAwayFromZero(position);
    if (Math.abs(position - index) > 0.1 || index <= previousIndex) onFrameGrid = false;
    previousIndex = index;
    count = Math.max(count, index + 1);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    errorText = (errorText + chunk.toString('utf8')).slice(-1000);
  });
  await new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`ffprobe exited with code ${String(code)}: ${errorText}`));
      else if (invalid || count <= 0) reject(new Error('Cannot determine video frame extent'));
      else resolve();
    });
  });
  return { frameCount: count, constantFrameRate, onFrameGrid, missingFrames: count - decoded };
}

export async function probeVideoFrameCount(
  file: string,
  fps: number,
  startSeconds: number,
  ffprobe = 'ffprobe',
): Promise<number> {
  return (await probeVideoTiming(file, fps, startSeconds, ffprobe)).frameCount;
}
