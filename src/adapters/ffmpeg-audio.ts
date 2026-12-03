// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/analyze/audio.nim (`loudness`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: Re-implemented: FFmpeg decodes to PCM through a pipe instead of libav, and the chunk peaks are computed in TypeScript. Optional sample-aligned timestamp offset trims or pads PCM; opt-in highpass/lowpass filters affect analysis only.
import { audioAnalysisFilters, type AudioBandpassOptions } from '../core/audio-bandpass.js';
import { spawn } from 'node:child_process';
import { toUnorm16 } from '../core/units.js';

export interface AudioLevelOptions extends AudioBandpassOptions {
  readonly ffmpeg?: string;
  /** Index among the audio streams. */
  readonly audioStream?: number;
  /** Sample rate of the stream (from ffprobe); FFmpeg keeps it unchanged. */
  readonly sampleRate: number;
  /** Channel count of the stream (from ffprobe). */
  readonly channels: number;
  /** Timebase in frames per second (the analysis frame rate). */
  readonly fps: number;
  /** Only this 0-based channel; -1 (default) uses all channels. */
  readonly channel?: number;
  /** Audio start minus video start, in seconds. Trim earlier audio or pad later audio. */
  readonly offsetSeconds?: number;
}

/**
 * Audio levels (Unorm16 integers, one per timebase frame), reproducing Auto-Editor's `audio`
 * analysis: the peak absolute sample of each timebase-frame-sized chunk divided by 32767.
 * Chunk sizes follow upstream's accumulated rounding error so they stay aligned over time.
 *
 * FFmpeg decodes to interleaved signed 16-bit PCM at the source sample rate and channel layout.
 */
export async function audioLevels(file: string, options: AudioLevelOptions): Promise<number[]> {
  const { ffmpeg = 'ffmpeg', audioStream = 0, sampleRate, channels, fps, channel = -1 } = options;
  if (!Number.isFinite(options.offsetSeconds ?? 0)) throw new Error('Invalid audio offset');
  if (sampleRate <= 0 || channels <= 0) throw new Error('Invalid audio stream information');
  const offsetSamples = Math.round((options.offsetSeconds ?? 0) * sampleRate);
  const filters = audioAnalysisFilters(options, sampleRate);
  if (offsetSamples > 0) filters.push(`adelay=${String(offsetSamples)}S:all=1`);
  else if (offsetSamples < 0) filters.push(`atrim=start_sample=${String(-offsetSamples)}`);
  const args = [
    '-v',
    'error',
    '-i',
    file,
    '-map',
    `0:a:${String(audioStream)}`,
    ...(filters.length === 0 ? [] : ['-af', filters.join(',')]),
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    'pipe:1',
  ];
  const exactSize = sampleRate / fps;
  const maxSize = Math.ceil(exactSize);
  const frameBytes = 2 * channels;

  return new Promise<number[]>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const levels: number[] = [];
    let pending = Buffer.alloc(0);
    let accumulatedError = 0;
    let stderrText = '';

    /** Peak of the first `size` sample frames of `pending`, which are then consumed. */
    const readChunk = (size: number): number => {
      let peak = 0;
      const samples = size * channels;
      for (let i = channel >= 0 ? channel : 0; i < samples; i += channel >= 0 ? channels : 1) {
        const value = Math.abs(pending.readInt16LE(i * 2));
        if (value > peak) peak = value;
      }
      pending = pending.subarray(size * frameBytes);
      return toUnorm16(Math.min(peak / 32767, 1));
    };

    const nextSize = (): number => {
      const withError = exactSize + accumulatedError;
      const size = Math.min(Math.round(withError), maxSize);
      accumulatedError = withError - size;
      return size;
    };

    child.on('error', reject);
    child.stderr.on('data', (chunk: Buffer) => {
      stderrText = (stderrText + chunk.toString('utf8')).slice(-4000);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      while (Math.floor(pending.length / frameBytes) >= maxSize) levels.push(readChunk(nextSize()));
    });
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg exited with code ${String(code)}: ${stderrText.slice(-1000)}`));
        return;
      }
      // A partial last chunk still counts (it reads at most one chunk of what is left).
      const left = Math.floor(pending.length / frameBytes);
      if (left > 0) levels.push(readChunk(Math.min(nextSize(), left)));
      resolve(levels);
    });
  });
}
