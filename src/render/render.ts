import { spawn } from 'node:child_process';
import { lstat, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { probeMedia, probeVideoTiming } from '../adapters/ffprobe.js';
import { runCapture } from '../adapters/process.js';
import type { Interval } from '../core/intervals.js';
import type { Rational } from '../core/timebase.js';
import { buildFastForwardGraph } from './fast-forward.js';
import { buildRenderGraph } from './graph.js';
import { publishExclusive } from './publish.js';

const hardwareEncoders = ['h264_nvenc', 'h264_videotoolbox', 'h264_qsv', 'h264_amf'] as const;
type HardwareEncoder = (typeof hardwareEncoders)[number];

export interface RenderOptions {
  readonly timebase: Rational;
  readonly totalFrames: number;
  readonly ffmpeg?: string;
  readonly ffprobe?: string;
  readonly audioStream?: number;
  readonly fadeSeconds?: number;
  readonly signal?: AbortSignal;
  /** Write no audio track. */
  readonly dropAudio?: boolean;
  /** Sample removed intervals at this integer speed; needs `dropAudio` when there is audio. */
  readonly removedSpeed?: number;
  readonly hardwareEncoding?: { readonly encoder: HardwareEncoder; readonly bitrateKbps: number };
}

async function encode(executable: string, args: string[], signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const child = spawn(executable, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    windowsHide: true,
    ...(signal === undefined ? {} : { signal }),
  });
  let error: Error | undefined;
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-2000);
  });
  await new Promise<void>((resolve, reject) => {
    // Wait for close even after abort/error, so cleanup never races a still-writing child.
    child.on('error', (value) => {
      error = value;
    });
    child.on('close', (code) => {
      if (error !== undefined) reject(error);
      else if (code !== 0) reject(new Error(`FFmpeg failed (${String(code)}): ${stderr}`));
      else resolve();
    });
  });
}

export function videoEncodingArgs(hardware: RenderOptions['hardwareEncoding']): string[] {
  if (hardware === undefined)
    return ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p'];
  if (!hardwareEncoders.includes(hardware.encoder))
    throw new Error('Unsupported hardware H.264 encoder');
  if (!Number.isSafeInteger(hardware.bitrateKbps) || hardware.bitrateKbps <= 0)
    throw new Error('Hardware bitrate must be a positive integer in kbps');
  // NV12 has the same 8-bit 4:2:0 sampling and is accepted by the hardware paths.
  return ['-c:v', hardware.encoder, '-b:v', `${String(hardware.bitrateKbps)}k`, '-pix_fmt', 'nv12'];
}

function normalizedSar(value: string | undefined): string {
  return value === undefined || value === '0:1' || value === 'N/A' ? '1:1' : value;
}

/** Encode and validate privately, then publish under an exclusively claimed name (never overwrite). */
export async function renderVideo(
  input: string,
  output: string,
  intervals: readonly Interval[],
  options: RenderOptions,
) {
  options.signal?.throwIfAborted();
  const encodingArgs = videoEncodingArgs(options.hardwareEncoding);
  if (extname(output).toLowerCase() !== '.mp4') throw new Error('Output must use .mp4');
  const source = await realpath(input);
  const sourceInfo = await lstat(source);
  if (!sourceInfo.isFile()) throw new Error('Input must be a regular file');
  const outputParent = await realpath(dirname(resolve(output)));
  const target = join(outputParent, basename(output));
  if (source === target) throw new Error('Output must not be the input');
  try {
    await lstat(target);
    throw new Error('Output already exists; refusing to overwrite');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const media = await probeMedia(source, options.ffprobe);
  const video = media.videos[0];
  if (video === undefined) throw new Error('No video stream');
  if (
    video.pixFmt !== 'yuv420p' ||
    video.colorTransfer === 'smpte2084' ||
    video.colorTransfer === 'arib-std-b67'
  )
    throw new Error('Only SDR yuv420p video is supported; HDR requires separate handling');
  const fps = options.timebase.num / options.timebase.den;
  if (!(Number.isFinite(fps) && fps > 0)) throw new Error('Invalid timebase');
  const timing = await probeVideoTiming(source, fps, video.startTime, options.ffprobe);
  // Tolerate dropped frames, not footage that really has a variable frame rate.
  if (!timing.onFrameGrid || timing.missingFrames > Math.max(3, timing.frameCount / 100))
    throw new Error(
      'Variable frame rate or mismatched timebase is not supported for rendering. For VFR input, convert a copy to CFR, then analyze it again.',
    );
  if (timing.frameCount !== options.totalFrames)
    throw new Error('Source length does not match the supplied frame count');
  const audioIndex = options.audioStream ?? 0;
  if (!Number.isSafeInteger(audioIndex) || audioIndex < 0)
    throw new Error('Invalid audio stream index');
  const selected = media.audios[audioIndex];
  if (options.audioStream !== undefined && selected === undefined)
    throw new Error('Selected audio stream does not exist');
  const audio = options.dropAudio === true ? undefined : selected;
  if (options.removedSpeed !== undefined && audio !== undefined)
    throw new Error('Fast-forward cannot change the speed of audio; set dropAudio to leave it out');
  // OBS recordings often lack one or two frames, usually just before the last one. Hold the previous
  // frame there, as players and the analysis do, so frame numbers keep matching the decisions.
  const filled = timing.constantFrameRate
    ? undefined
    : {
        label: '[vfilled]',
        graph: `[0:v:0]setpts=PTS-STARTPTS,fps=fps=${String(options.timebase.num)}/${String(options.timebase.den)}:round=near[vfilled];`,
      };
  const fastForward =
    options.removedSpeed === undefined
      ? undefined
      : buildFastForwardGraph(
          intervals,
          options.totalFrames,
          options.timebase,
          options.removedSpeed,
          filled?.label,
        );
  const graph =
    fastForward ??
    buildRenderGraph(intervals, options.timebase, {
      totalFrames: options.totalFrames,
      ...(filled === undefined ? {} : { videoInput: filled.label }),
      ...(options.fadeSeconds === undefined ? {} : { fadeSeconds: options.fadeSeconds }),
      ...(audio === undefined
        ? {}
        : {
            audio: {
              index: audioIndex,
              offsetSeconds: audio.startTime - video.startTime,
              sampleRate: audio.sampleRate,
            },
          }),
    });
  options.signal?.throwIfAborted();
  const temporaryDirectory = await mkdtemp(join(outputParent, '.hwvac-'));
  const temporary = join(temporaryDirectory, 'output.mp4');
  const ffmpeg = options.ffmpeg ?? 'ffmpeg';
  try {
    const graphFile = join(temporaryDirectory, 'filters.txt');
    await writeFile(graphFile, (filled?.graph ?? '') + graph.graph);
    const encodeWithGraph = (graphOption: string) =>
      encode(
        ffmpeg,
        [
          '-v',
          'error',
          '-nostdin',
          '-n',
          '-i',
          source,
          graphOption,
          graphFile,
          '-map',
          '[vout]',
          ...(audio === undefined ? [] : ['-map', '[aout]', '-c:a', 'aac']),
          ...encodingArgs,
          '-r',
          `${String(options.timebase.num)}/${String(options.timebase.den)}`,
          '-fps_mode',
          'cfr',
          '-movflags',
          '+faststart',
          temporary,
        ],
        options.signal,
      );
    try {
      await encodeWithGraph('-/filter_complex');
    } catch (error) {
      // Older FFmpeg releases support only the dedicated script option.
      if (
        !(error instanceof Error) ||
        !error.message.includes("Unrecognized option '/filter_complex'")
      )
        throw error;
      await encodeWithGraph('-filter_complex_script');
    }
    options.signal?.throwIfAborted();
    const produced = await probeMedia(temporary, options.ffprobe);
    const outVideo = produced.videos[0];
    if (
      outVideo === undefined ||
      outVideo.codec !== 'h264' ||
      outVideo.width !== video.width ||
      outVideo.height !== video.height ||
      normalizedSar(outVideo.sampleAspectRatio) !== normalizedSar(video.sampleAspectRatio) ||
      produced.audios.length !== (audio === undefined ? 0 : 1) ||
      (audio !== undefined &&
        (produced.audios[0]?.codec !== 'aac' || produced.audios[0].channels !== audio.channels))
    )
      throw new Error('Output stream validation failed');
    const outTiming = await probeVideoTiming(temporary, fps, outVideo.startTime, options.ffprobe);
    const keptFrames = intervals.reduce((sum, interval) => sum + interval.end - interval.start, 0);
    const outputFrames = fastForward?.outputFrames ?? keptFrames;
    if (!outTiming.constantFrameRate || outTiming.frameCount !== outputFrames)
      throw new Error('Output frame count validation failed');
    // Decode the completed file before publishing, including the selected audio.
    await runCapture(ffmpeg, ['-v', 'error', '-xerror', '-i', temporary, '-f', 'null', '-']);
    options.signal?.throwIfAborted();
    const currentSource = await lstat(source);
    if (
      currentSource.size !== sourceInfo.size ||
      currentSource.mtimeMs !== sourceInfo.mtimeMs ||
      currentSource.ino !== sourceInfo.ino
    )
      throw new Error('Source changed during rendering');
    await publishExclusive(temporary, target);
    return {
      output: target,
      keptFrames,
      outputFrames,
      filledFrames: timing.missingFrames,
      ...(fastForward === undefined ? {} : { speedSegments: fastForward.segments }),
      audioStream: audio?.index,
      allKept: keptFrames === options.totalFrames,
    };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
