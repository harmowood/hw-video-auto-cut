import { parseRational, type Rational } from '../core/timebase.js';
import { runCapture } from './process.js';

export interface VideoStreamInfo {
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
  /** Index among the audio streams (the `n` of `-map 0:a:n`). */
  readonly index: number;
  readonly sampleRate: number;
  readonly channels: number;
  readonly startTime: number;
}

export interface MediaInfo {
  readonly videos: readonly VideoStreamInfo[];
  readonly audios: readonly AudioStreamInfo[];
  readonly durationSeconds: number | undefined;
}

interface ProbeStream {
  codec_type?: string;
  avg_frame_rate?: string;
  start_time?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  sample_rate?: string;
  channels?: number;
}

interface ProbeOutput {
  streams?: ProbeStream[];
  format?: { duration?: string };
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
        avgFrameRate: parseRational(stream.avg_frame_rate ?? ''),
        startTime: numberOr(stream.start_time, 0),
        width: stream.width ?? 0,
        height: stream.height ?? 0,
        pixFmt: stream.pix_fmt ?? '',
      });
    } else if (stream.codec_type === 'audio') {
      audios.push({
        index: audios.length,
        sampleRate: numberOr(stream.sample_rate, 0),
        channels: stream.channels ?? 0,
        startTime: numberOr(stream.start_time, 0),
      });
    }
  }
  const duration = Number(data.format?.duration);
  return { videos, audios, durationSeconds: Number.isFinite(duration) ? duration : undefined };
}
