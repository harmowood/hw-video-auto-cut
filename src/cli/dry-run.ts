import { reportToEdl } from '../export/edl.js';
import {
  applyManualOverrides,
  parseManualRange,
  resolveManualRanges,
  type ManualRange,
} from '../core/manual.js';
import { maskToIntervals } from '../core/intervals.js';
import { captureBoundaryImages } from '../adapters/ffmpeg-thumbnails.js';
import { reportToHtml } from '../report/html.js';
import { describeAudioTracks, inspectFastForwardAudio } from './audio-tracks.js';
import { dryRunDefaults, readDryRunConfig, type DryRunDefaults } from './dry-run-config.js';
import { lstat, open, rm, stat } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { probeMedia } from '../adapters/ffprobe.js';
import { runCapture } from '../adapters/process.js';
import { parseRegion, type Region } from '../core/region.js';
import { makeSaneTimebase, rationalToFloat } from '../core/timebase.js';
import { durationToFrames, parseDuration, parseThreshold, type Duration } from '../core/units.js';
import { helpText, PACKAGE_NAME } from '../core/version.js';
import type { DetectionMode } from '../detection/detect.js';
import { detectMedia } from '../detection/media.js';
import { buildReport, reportToJson, type Report, type SettingValue } from '../report/report.js';

export class UsageError extends Error {}

export interface DryRunRequest {
  readonly file: string;
  readonly mode: DetectionMode;
  readonly motionThreshold: number;
  readonly audioThreshold: number;
  readonly marginBefore: Duration;
  readonly marginAfter: Duration;
  readonly minCut: Duration;
  readonly minClip: Duration;
  readonly audioStream?: number;
  readonly region?: Region;
  readonly width: number;
  readonly blur: number;
  readonly ffmpeg: string;
  readonly ffprobe: string;
  readonly noCache: boolean;
  readonly reportFormat?: 'json' | 'html' | 'edl';
  readonly dropFrame?: boolean;
  /** Write the report to this new file instead of stdout; an existing path is never replaced. */
  readonly reportFile?: string;
  readonly keep?: readonly ManualRange[];
  readonly cut?: readonly ManualRange[];
  readonly profile?: string;
  readonly audioHighpassHz?: number;
  readonly audioLowpassHz?: number;
  readonly parallelAnalysis?: boolean;
  /** Fast-forward removed parts at this speed instead of cutting them. */
  readonly removedSpeed?: number;
  /** Silence those parts instead of speeding up their sound. */
  readonly muteRemoved?: boolean;
}

/** Options shared by dry-run and cutting; each command rejects those of the other. */
export function parseCommandOptions(args: string[]) {
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      'dry-run': { type: 'boolean' },
      'drop-frame': { type: 'boolean' },
      keep: { type: 'string', multiple: true },
      cut: { type: 'string', multiple: true },
      'no-cache': { type: 'boolean' },
      config: { type: 'string' },
      profile: { type: 'string' },
      'parallel-analysis': { type: 'boolean' },
      mode: { type: 'string' },
      'motion-threshold': { type: 'string' },
      'audio-threshold': { type: 'string' },
      'margin-before': { type: 'string' },
      'margin-after': { type: 'string' },
      'min-cut': { type: 'string' },
      'min-clip': { type: 'string' },
      'removed-speed': { type: 'string' },
      'removed-audio': { type: 'string' },
      'audio-stream': { type: 'string' },
      'audio-highpass': { type: 'string' },
      'audio-lowpass': { type: 'string' },
      region: { type: 'string' },
      width: { type: 'string' },
      blur: { type: 'string' },
      ffmpeg: { type: 'string' },
      ffprobe: { type: 'string' },
      report: { type: 'string' },
      'report-file': { type: 'string' },
      'output-dir': { type: 'string' },
      recursive: { type: 'boolean' },
    },
  });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name) && token.name !== 'keep' && token.name !== 'cut')
      throw new Error(`Duplicate option --${token.name}`);
    seen.add(token.name);
  }
  return { values, positionals };
}

/** Strict parsing before touching media or external tools. */
export function parseDryRunArguments(args: string[], defaults: DryRunDefaults = {}): DryRunRequest {
  try {
    const { values } = parseCommandOptions(args);
    if (values['dry-run'] !== true) throw new Error('--dry-run is required');
    for (const name of ['output-dir', 'recursive'] as const) {
      if (values[name] !== undefined) throw new Error(`--${name} cannot be used with --dry-run`);
    }
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  return parseAnalysisArguments(args, defaults);
}

/** Read `--config` when given, then parse; every problem in arguments or config is a usage error. */
export async function withConfig<T>(
  args: string[],
  parse: (args: string[], defaults: DryRunDefaults) => T,
): Promise<T> {
  try {
    const config = parseCommandOptions(args).values.config;
    return parse(args, config === undefined ? {} : await readDryRunConfig(config));
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/** Analysis settings common to dry-run and cutting. */
export function parseAnalysisArguments(
  args: string[],
  defaults: DryRunDefaults = {},
): DryRunRequest {
  try {
    const { values: explicit, positionals } = parseCommandOptions(args);
    const values = { ...dryRunDefaults(explicit.profile, defaults), ...explicit };
    const file = positionals[0];
    if (positionals.length !== 1 || file === undefined || file === '')
      throw new Error('Specify exactly one input');
    if (values.report !== undefined && !['json', 'html', 'edl'].includes(values.report))
      throw new Error('Supported report formats are json, html and edl');
    if (values['drop-frame'] && values.report !== 'edl')
      throw new Error('--drop-frame requires --report edl');
    if (values['removed-speed'] !== undefined && values.report === 'edl')
      throw new Error('--removed-speed cannot be used with --report edl');
    const mode = values.mode ?? 'auto';
    if (!['motion', 'audio', 'combined', 'auto'].includes(mode))
      throw new Error('Invalid detection mode');
    if (values['motion-threshold'] === undefined || values['audio-threshold'] === undefined)
      throw new Error(
        'Specify both --motion-threshold and --audio-threshold (defaults are not calibrated yet)',
      );
    const duration = (text: string, nonnegative: boolean): Duration => {
      const parsed = parseDuration(text);
      const value = parsed.kind === 'frames' ? parsed.frames : parsed.milliseconds;
      if (!Number.isSafeInteger(value) || (nonnegative && value < 0))
        throw new Error('Invalid duration');
      return parsed;
    };
    const integer = (text: string, minimum: number): number => {
      const value = Number(text);
      if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < minimum)
        throw new Error('Invalid integer option');
      return value;
    };
    const removedSpeed =
      values['removed-speed'] === undefined ? undefined : integer(values['removed-speed'], 2);
    if (removedSpeed !== undefined && removedSpeed > 64)
      throw new Error('--removed-speed must be an integer from 2 to 64');
    const removedAudio = values['removed-audio'];
    if (removedAudio !== undefined && !['speed', 'mute'].includes(removedAudio))
      throw new Error('--removed-audio must be speed or mute');
    if (removedAudio !== undefined && removedSpeed === undefined)
      throw new Error('--removed-audio requires --removed-speed');
    let region: Region | undefined;
    if (values.region !== undefined) {
      const parts = values.region.split(',');
      if (parts.length !== 4 || parts.some((v) => v.trim() === ''))
        throw new Error('Region must be x,y,w,h fractions');
      const [x = NaN, y = NaN, w = NaN, h = NaN] = parts.map(Number);
      region = parseRegion({ x, y, w, h });
    }
    const blur = Number(values.blur ?? '9');
    if (!Number.isFinite(blur) || blur < 0 || values.blur?.trim() === '')
      throw new Error('Invalid blur');
    // Same precedence as `hwvac doctor`, so a passing diagnosis describes the tools used here.
    const ffmpeg = values.ffmpeg ?? process.env['HWVAC_FFMPEG'] ?? 'ffmpeg';
    const ffprobe = values.ffprobe ?? process.env['HWVAC_FFPROBE'] ?? 'ffprobe';
    if (values['report-file']?.trim() === '') throw new Error('Report file path cannot be empty');
    if (ffmpeg.trim() === '' || ffprobe.trim() === '')
      throw new Error('Executable paths cannot be empty');
    const cutoff = (text: string | undefined): number | undefined => {
      if (text === undefined) return undefined;
      const value = Number(text);
      if (text.trim() === '' || !Number.isFinite(value) || value <= 0)
        throw new Error('Audio cutoff must be a positive number in Hz');
      return value;
    };
    const audioHighpassHz = cutoff(values['audio-highpass']);
    const audioLowpassHz = cutoff(values['audio-lowpass']);
    if (
      audioHighpassHz !== undefined &&
      audioLowpassHz !== undefined &&
      audioHighpassHz >= audioLowpassHz
    )
      throw new Error('Audio highpass cutoff must be below lowpass cutoff');
    return {
      file,
      keep: (values.keep ?? []).map(parseManualRange),
      cut: (values.cut ?? []).map(parseManualRange),
      ...(values.profile === undefined ? {} : { profile: values.profile }),
      ...(audioHighpassHz === undefined ? {} : { audioHighpassHz }),
      ...(audioLowpassHz === undefined ? {} : { audioLowpassHz }),
      mode: mode as DetectionMode,
      motionThreshold: parseThreshold(values['motion-threshold']),
      audioThreshold: parseThreshold(values['audio-threshold']),
      marginBefore: duration(values['margin-before'] ?? '0s', false),
      marginAfter: duration(values['margin-after'] ?? '0s', false),
      minCut: duration(values['min-cut'] ?? '0s', true),
      minClip: duration(values['min-clip'] ?? '0s', true),
      ...(values['audio-stream'] === undefined
        ? {}
        : { audioStream: integer(values['audio-stream'], 0) }),
      ...(region === undefined ? {} : { region }),
      width: integer(values.width ?? '400', 1),
      blur,
      ffmpeg,
      ffprobe,
      noCache: values['no-cache'] ?? false,
      reportFormat: (values.report ?? 'json') as 'json' | 'html' | 'edl',
      dropFrame: values['drop-frame'] ?? false,
      ...(values['report-file'] === undefined ? {} : { reportFile: values['report-file'] }),
      parallelAnalysis: values['parallel-analysis'] ?? false,
      ...(removedSpeed === undefined ? {} : { removedSpeed, muteRemoved: removedAudio === 'mute' }),
    };
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/** Analyze and build the native JSON report; no video or report files are written. */
export async function analyzeDryRun(request: DryRunRequest, version: string): Promise<Report> {
  const path = resolve(request.file);
  const before = await lstat(path);
  if (!before.isFile() || !['.mp4', '.mkv', '.mov', '.webm'].includes(extname(path).toLowerCase()))
    throw new Error('Input must be a regular MP4/MKV/MOV/WebM file');
  const video = (await probeMedia(path, request.ffprobe)).videos[0];
  if (video === undefined) throw new Error('Input has no video stream');
  const timebase = makeSaneTimebase(video.avgFrameRate);
  const fps = rationalToFloat(timebase);
  const result = await detectMedia(path, {
    ...(request.audioHighpassHz === undefined ? {} : { audioHighpassHz: request.audioHighpassHz }),
    ...(request.audioLowpassHz === undefined ? {} : { audioLowpassHz: request.audioLowpassHz }),
    mode: request.mode,
    motionThreshold: request.motionThreshold,
    audioThreshold: request.audioThreshold,
    marginBefore: durationToFrames(request.marginBefore, fps),
    marginAfter: durationToFrames(request.marginAfter, fps),
    minCut: durationToFrames(request.minCut, fps),
    minClip: durationToFrames(request.minClip, fps),
    ...(request.audioStream === undefined ? {} : { audioStream: request.audioStream }),
    ...(request.region === undefined ? {} : { region: request.region }),
    width: request.width,
    blur: request.blur,
    ffmpeg: request.ffmpeg,
    ffprobe: request.ffprobe,
    cache: { enabled: !request.noCache },
    parallelAnalysis: request.parallelAnalysis ?? false,
  });
  const after = await lstat(path);
  if (
    before.ino !== after.ino ||
    before.size !== after.size ||
    before.mtimeMs !== after.mtimeMs ||
    result.timebase.num !== timebase.num ||
    result.timebase.den !== timebase.den
  )
    throw new Error('Input changed during analysis');
  const { keep, cut, manualMask } = (() => {
    try {
      const keep = resolveManualRanges(request.keep ?? [], result.timebase, result.frameCount);
      const cut = resolveManualRanges(request.cut ?? [], result.timebase, result.frameCount);
      return { keep, cut, manualMask: applyManualOverrides(result.mask, keep, cut) };
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
  })();
  const settings: Record<string, SettingValue> = {
    motion_threshold_unorm16: result.settings.motionThreshold,
    audio_threshold_unorm16: result.settings.audioThreshold,
    margin_before_frames: result.settings.marginBefore,
    margin_after_frames: result.settings.marginAfter,
    min_cut_frames: result.settings.minCut,
    min_clip_frames: result.settings.minClip,
    audio_state: result.audioState,
    cache_enabled: !request.noCache,
    manual_keep_frames: JSON.stringify(keep),
    manual_cut_frames: JSON.stringify(cut),
    manual_override_order: 'after-margin-and-smoothing; conflicting-manual-ranges-rejected',
    ...(request.profile === undefined ? {} : { profile: request.profile }),
    ...(request.removedSpeed === undefined
      ? {}
      : { removed_audio: request.muteRemoved === true ? 'mute' : 'speed' }),
    parallel_analysis_requested: request.parallelAnalysis ?? false,
    ffmpeg_version: (await runCapture(request.ffmpeg, ['-version'])).split(/\r?\n/)[0] ?? '',
    ffprobe_version: (await runCapture(request.ffprobe, ['-version'])).split(/\r?\n/)[0] ?? '',
  };
  for (const [key, value] of Object.entries(result.analysisSettings)) settings[key] = value ?? null;
  settings.crop_x = result.crop?.x ?? null;
  settings.crop_y = result.crop?.y ?? null;
  settings.crop_width = result.crop?.width ?? null;
  settings.crop_height = result.crop?.height ?? null;
  return buildReport({
    tool: { name: PACKAGE_NAME, version },
    path: request.file,
    totalFrames: result.frameCount,
    timebase: result.timebase,
    mode: { requested: result.requestedMode, used: result.effectiveMode },
    settings,
    kept: maskToIntervals(manualMask),
    ...(request.removedSpeed === undefined ? {} : { removedSpeed: request.removedSpeed }),
    warnings: [
      ...result.warnings,
      ...(keep.length + cut.length === 0
        ? []
        : [
            {
              code: 'manual-overrides-applied',
              message:
                'Manual source-frame ranges were applied after automatic margin and smoothing.',
            },
          ]),
    ],
  });
}

/** Fail before a long analysis when the report could not be written anyway. */
async function assertReportFileAvailable(path: string): Promise<void> {
  try {
    await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (!(await stat(dirname(path))).isDirectory())
      throw new Error('Report folder is not a directory', { cause: error });
    return;
  }
  throw new Error(`Report file already exists; refusing to overwrite: ${path}`);
}

/** Create the report exclusively as UTF-8, removing only our own file when writing fails. */
async function writeReportFile(path: string, text: string): Promise<void> {
  const handle = await open(path, 'wx');
  try {
    await handle.writeFile(text, 'utf8');
  } catch (error) {
    await handle.close();
    await rm(path, { force: true });
    throw error;
  }
  await handle.close();
}

export interface DryRunIO {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

/** Usage errors exit 2, execution errors exit 1; only successful report text goes to stdout (or --report-file). */
export async function runDryRunCli(
  args: string[],
  version: string,
  io: DryRunIO,
  analyze: typeof analyzeDryRun = analyzeDryRun,
  describeTracks: typeof describeAudioTracks = describeAudioTracks,
  inspectAudio: typeof inspectFastForwardAudio = inspectFastForwardAudio,
): Promise<number> {
  try {
    if (args.some((arg) => arg === '--help' || arg === '-h')) {
      let help = false;
      try {
        help = parseCommandOptions(args).values.help === true;
      } catch (error) {
        throw new UsageError(error instanceof Error ? error.message : String(error));
      }
      if (help) {
        io.stdout(helpText(version));
        return 0;
      }
    }
    const request = await withConfig(args, parseDryRunArguments);
    const reportFile = request.reportFile === undefined ? undefined : resolve(request.reportFile);
    if (reportFile !== undefined) await assertReportFileAvailable(reportFile);
    const audioLines = await (request.removedSpeed === undefined
      ? describeTracks(request)
      : inspectAudio(request).then(({ lines }) => lines));
    for (const line of audioLines) io.stderr(`${line}\n`);
    const report = await analyze(request, version);
    io.stderr(`Mode: ${report.mode.requested} -> ${report.mode.used}\n`);
    for (const warning of report.warnings) io.stderr(`[${warning.code}] ${warning.message}\n`);
    const output =
      request.reportFormat === 'edl'
        ? reportToEdl(report, { dropFrame: request.dropFrame ?? false })
        : request.reportFormat === 'html'
          ? reportToHtml(
              report,
              await captureBoundaryImages(report, request.file, request.ffmpeg, request.ffprobe),
            )
          : reportToJson(report);
    if (request.reportFormat === 'edl')
      io.stderr(
        'EDL: video-only cuts; match the editor project rate and relink the original source.\n',
      );
    if (reportFile === undefined) io.stdout(output);
    else {
      await writeReportFile(reportFile, output);
      io.stderr(`Report: ${reportFile}\n`);
    }
    return 0;
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return error instanceof UsageError ? 2 : 1;
  }
}
