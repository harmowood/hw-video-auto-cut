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
  const timebase = makeSaneTimebase(video.avgFrameRate);
  const fps = rationalToFloat(timebase);
  const crop =
    options.region === undefined
      ? undefined
      : regionToCrop(video, options.region, chromaShift(video.pixFmt));
  const analyzeMotion = () =>
    motionLevels(file, {
      fps,
      startSeconds: video.startTime,
      crop,
      ...(options.ffmpeg === undefined ? {} : { ffmpeg: options.ffmpeg }),
      ...(options.width === undefined ? {} : { width: options.width }),
      ...(options.blur === undefined ? {} : { blur: options.blur }),
    });
  // Reuse motion decoding when needed; audio-only mode probes timestamps without pixel analysis.
  const motion = options.mode === 'audio' ? undefined : await analyzeMotion();
  const videoFrameCount =
    motion?.length ?? (await probeVideoFrameCount(file, fps, video.startTime, options.ffprobe));
  const result = await detect(
    {
      videoFrameCount,
      motion: () => (motion === undefined ? analyzeMotion() : Promise.resolve(motion)),
      ...(audio === undefined
        ? {}
        : {
            audio: () => {
              return audioLevels(file, {
                fps,
                offsetSeconds: audio.startTime - video.startTime,
                audioStream,
                sampleRate: audio.sampleRate,
                channels: audio.channels,
                ...(options.ffmpeg === undefined ? {} : { ffmpeg: options.ffmpeg }),
              });
            },
          }),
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
      audioOffsetSeconds: audio === undefined ? undefined : audio.startTime - video.startTime,
    },
  };
}
