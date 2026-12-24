import { audioAnalysisFilters } from '../core/audio-bandpass.js';
import { cachedLevels, type CacheOptions } from '../adapters/level-cache.js';
import { runCapture } from '../adapters/process.js';
import { audioLevels } from '../adapters/ffmpeg-audio.js';
import { motionLevels } from '../adapters/ffmpeg-video.js';
import { probeMedia, probeVideoFrameCount } from '../adapters/ffprobe.js';
import { chromaShift, regionToCrop, type Region } from '../core/region.js';
import { makeSaneTimebase, rationalToFloat } from '../core/timebase.js';
import { detect, type DetectionOptions } from './detect.js';

export interface MediaDetectionOptions extends DetectionOptions {
  readonly ffmpeg?: string;
  readonly ffprobe?: string;
  readonly audioStream?: number;
  readonly region?: Region;
  readonly width?: number;
  readonly blur?: number;
  readonly audioHighpassHz?: number;
  readonly audioLowpassHz?: number;
  readonly parallelAnalysis?: boolean;
  /** Defaults to the per-user level cache; enabled:false bypasses reads and writes. */
  readonly cache?: CacheOptions;
}

/** Analyze locally; returns decisions and provenance for a future CLI/report consumer. Never writes media. */
export async function detectMedia(file: string, options: MediaDetectionOptions) {
  const media = await probeMedia(file, options.ffprobe);
  const video = media.videos[0];
  if (video === undefined) throw new Error('A video stream is required');
  const audioStream = options.audioStream ?? 0;
  if (!Number.isSafeInteger(audioStream) || audioStream < 0)
    throw new Error('Invalid audio stream index');
  const audio = media.audios[audioStream];
  if (options.audioStream !== undefined && audio === undefined) {
    throw new Error(`Audio stream ${String(audioStream)} does not exist`);
  }
  const bandpass = {
    ...(options.audioHighpassHz === undefined ? {} : { highpassHz: options.audioHighpassHz }),
    ...(options.audioLowpassHz === undefined ? {} : { lowpassHz: options.audioLowpassHz }),
  };
  if (options.audioHighpassHz !== undefined || options.audioLowpassHz !== undefined) {
    if (audio === undefined) throw new Error('Audio bandpass requires an audio track');
    audioAnalysisFilters(bandpass, audio.sampleRate);
  }
  const timebase = makeSaneTimebase(video.avgFrameRate);
  const fps = rationalToFloat(timebase);
  const crop =
    options.region === undefined
      ? undefined
      : regionToCrop(video, options.region, chromaShift(video.pixFmt));
  // Include the actual decoder build, not just its path: upgrades can change decoded levels.
  const decoder =
    options.cache?.enabled === false
      ? ''
      : await runCapture(options.ffmpeg ?? 'ffmpeg', ['-version']);
  const params = { algorithm: 1, decoder, executable: options.ffmpeg ?? 'ffmpeg', timebase };
  const analyzeMotion = () =>
    cachedLevels(
      {
        file,
        kind: 'motion',
        params: {
          ...params,
          videoStream: video.index,
          startSeconds: video.startTime,
          // Keep these defaults in sync with motionLevels. Resolved values are part of the key.
          width: options.width ?? 400,
          blur: options.blur ?? 9,
          crop: crop ?? null,
        },
      },
      () =>
        motionLevels(file, {
          fps,
          startSeconds: video.startTime,
          crop,
          ...(options.ffmpeg === undefined ? {} : { ffmpeg: options.ffmpeg }),
          ...(options.width === undefined ? {} : { width: options.width }),
          ...(options.blur === undefined ? {} : { blur: options.blur }),
        }),
      options.cache,
    );
  const analyzeAudio =
    audio === undefined
      ? undefined
      : () =>
          cachedLevels(
            {
              file,
              kind: 'audio',
              params: {
                ...params,
                audioStream,
                highpassHz: options.audioHighpassHz ?? null,
                lowpassHz: options.audioLowpassHz ?? null,
                sampleRate: audio.sampleRate,
                channels: audio.channels,
                offsetSeconds: audio.startTime - video.startTime,
              },
            },
            () =>
              audioLevels(file, {
                ...bandpass,
                fps,
                offsetSeconds: audio.startTime - video.startTime,
                audioStream,
                sampleRate: audio.sampleRate,
                channels: audio.channels,
                ...(options.ffmpeg === undefined ? {} : { ffmpeg: options.ffmpeg }),
              }),
            options.cache,
          );
  // Only modes that need both streams start two decoders together. Wait for both to
  // settle on failure so a subsequent job cannot overlap a decoder from this job.
  let motion: number[] | undefined;
  let audioSource = analyzeAudio;
  if (
    options.parallelAnalysis &&
    analyzeAudio !== undefined &&
    (options.mode === 'auto' || options.mode === 'combined')
  ) {
    const [motionResult, audioResult] = await Promise.allSettled([analyzeMotion(), analyzeAudio()]);
    if (motionResult.status === 'rejected') throw motionResult.reason as unknown;
    if (audioResult.status === 'rejected') throw audioResult.reason as unknown;
    motion = motionResult.value;
    audioSource = () => Promise.resolve(audioResult.value);
  } else if (options.mode !== 'audio') {
    motion = await analyzeMotion();
  }
  const videoFrameCount =
    motion?.length ?? (await probeVideoFrameCount(file, fps, video.startTime, options.ffprobe));
  const result = await detect(
    {
      videoFrameCount,
      motion: () => (motion === undefined ? analyzeMotion() : Promise.resolve(motion)),
      ...(audioSource === undefined ? {} : { audio: audioSource }),
    },
    options,
  );
  return {
    ...result,
    timebase,
    media,
    audioStream: audio?.index,
    crop,
    analysisSettings: {
      videoStream: video.index,
      width: options.width ?? 400,
      blur: options.blur ?? 9,
      audioStream: audio?.index,
      sampleRate: audio?.sampleRate,
      channels: audio?.channels,
      audioHighpassHz: options.audioHighpassHz,
      audioLowpassHz: options.audioLowpassHz,
      audioOffsetSeconds: audio === undefined ? undefined : audio.startTime - video.startTime,
    },
  };
}
