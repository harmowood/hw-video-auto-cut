import { lstat, mkdir, rmdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { helpText } from '../core/version.js';
import { discoverInputs, type InputJob } from '../input/discover.js';
import { renderVideo } from '../render/render.js';
import { describeAudioTracks, inspectFastForwardAudio } from './audio-tracks.js';
import {
  analyzeDryRun,
  parseAnalysisArguments,
  parseCommandOptions,
  UsageError,
  withConfig,
  type DryRunIO,
  type DryRunRequest,
} from './dry-run.js';
import type { DryRunDefaults } from './dry-run-config.js';

export interface CutRequest {
  readonly analysis: DryRunRequest;
  readonly outputDirectory?: string;
  readonly recursive: boolean;
}

export interface CutDependencies {
  readonly signal?: AbortSignal;
  readonly analyze?: typeof analyzeDryRun;
  readonly render?: typeof renderVideo;
  readonly describeTracks?: typeof describeAudioTracks;
  readonly inspectAudio?: typeof inspectFastForwardAudio;
}

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function parseCutArguments(args: string[], defaults: DryRunDefaults = {}): CutRequest {
  const analysis = parseAnalysisArguments(args, defaults);
  const { values } = parseCommandOptions(args);
  for (const name of ['report', 'report-file', 'drop-frame'] as const) {
    if (values[name] !== undefined) throw new UsageError(`--${name} requires --dry-run`);
  }
  const outputDirectory = values['output-dir'];
  if (outputDirectory?.trim() === '') throw new UsageError('Output folder cannot be empty');
  return {
    analysis,
    ...(outputDirectory === undefined ? {} : { outputDirectory }),
    recursive: values.recursive ?? false,
  };
}

/** Remove the folders that `mkdir` created for a failed output, as long as they are empty. */
async function removeCreatedFolders(folder: string, firstCreated: string): Promise<void> {
  const last = dirname(resolve(firstCreated));
  for (let path = resolve(folder); path !== last && path !== dirname(path); path = dirname(path)) {
    try {
      await rmdir(path);
    } catch {
      return;
    }
  }
}

async function cutOne(
  job: InputJob,
  request: CutRequest,
  version: string,
  io: DryRunIO,
  dependencies: CutDependencies,
): Promise<void> {
  const {
    signal,
    analyze = analyzeDryRun,
    render = renderVideo,
    describeTracks = describeAudioTracks,
    inspectAudio = inspectFastForwardAudio,
  } = dependencies;
  const analysis = { ...request.analysis, file: job.input };
  const { removedSpeed } = analysis;
  const before = await lstat(job.input);
  const abortable = signal === undefined ? {} : { signal };
  const audio =
    removedSpeed === undefined
      ? { lines: await describeTracks(analysis, abortable), silent: false }
      : await inspectAudio(analysis, abortable);
  for (const line of audio.lines) io.stderr(`${line}\n`);
  const report = await analyze(analysis, version);
  signal?.throwIfAborted();
  io.stderr(`Mode: ${report.mode.requested} -> ${report.mode.used}\n`);
  for (const warning of report.warnings) io.stderr(`[${warning.code}] ${warning.message}\n`);
  if (report.status === 'all_removed' && removedSpeed === undefined)
    throw new Error('Nothing is kept, so no video was written');
  const after = await lstat(job.input);
  if (before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs)
    throw new Error('Input changed before rendering');
  io.stderr(
    `Keeping ${String(report.summary.kept_frames)} of ${String(report.input.frames)} frames in ${String(report.kept.length)} parts${
      removedSpeed === undefined || report.removed.length === 0
        ? ''
        : `, the rest at ${String(removedSpeed)}x (${String(report.summary.output_frames)} frames in total)`
    }; encoding...\n`,
  );
  const folder = dirname(job.output);
  const created = await mkdir(folder, { recursive: true });
  try {
    const result = await render(
      job.input,
      job.output,
      report.kept.map((range) => ({ start: range.start_frame, end: range.end_frame })),
      {
        timebase: report.timebase,
        totalFrames: report.input.frames,
        ffmpeg: analysis.ffmpeg,
        ffprobe: analysis.ffprobe,
        ...(analysis.audioStream === undefined ? {} : { audioStream: analysis.audioStream }),
        ...(removedSpeed === undefined
          ? {}
          : { removedSpeed, muteRemoved: analysis.muteRemoved ?? false, dropAudio: audio.silent }),
        ...(signal === undefined ? {} : { signal }),
      },
    );
    if (result.filledFrames > 0)
      io.stderr(
        `[missing-frames] ${String(result.filledFrames)} missing source frames are shown as the previous frame.\n`,
      );
    io.stdout(`${result.output}\n`);
  } catch (error) {
    if (created !== undefined) await removeCreatedFolders(folder, created);
    throw error;
  }
}

/**
 * Cut one file, or each video of a folder in turn. Written paths go to stdout, everything else to
 * stderr. Exit codes: 0 all written, 1 any failure, 2 usage error, 130 interrupted.
 */
export async function runCutCli(
  args: string[],
  version: string,
  io: DryRunIO,
  dependencies: CutDependencies = {},
): Promise<number> {
  const { signal } = dependencies;
  try {
    let help = false;
    try {
      help = parseCommandOptions(args).values.help === true;
    } catch (error) {
      throw new UsageError(message(error));
    }
    if (help) {
      io.stdout(helpText(version));
      return 0;
    }
    const request = await withConfig(args, parseCutArguments);
    const manual = (request.analysis.keep?.length ?? 0) + (request.analysis.cut?.length ?? 0) > 0;
    if (manual || request.recursive) {
      const directory = await lstat(request.analysis.file).then(
        (info) => info.isDirectory(),
        () => undefined, // Discovery reports a missing input below.
      );
      if (manual && directory === true)
        throw new UsageError('--keep and --cut refer to one video; specify a file, not a folder');
      if (request.recursive && directory === false)
        throw new UsageError('--recursive requires a folder');
    }
    const { jobs, failures } = await discoverInputs(request.analysis.file, {
      recursive: request.recursive,
      ...(request.outputDirectory === undefined
        ? {}
        : { outputDirectory: request.outputDirectory }),
    });
    for (const failure of failures) io.stderr(`Failed: ${failure.path}: ${failure.message}\n`);
    let failed = failures.length;
    let written = 0;
    if (jobs.length + failed === 0) {
      io.stderr('No MP4/MKV/MOV/WebM videos found\n');
      return 1;
    }
    for (const [index, job] of jobs.entries()) {
      if (signal?.aborted) break;
      io.stderr(`[${String(index + 1)}/${String(jobs.length)}] ${job.input}\n`);
      try {
        await cutOne(job, request, version, io, dependencies);
        written++;
      } catch (error) {
        if (signal?.aborted) break;
        if (error instanceof UsageError) throw error;
        failed++;
        io.stderr(`Failed: ${job.input}: ${message(error)}\n`);
      }
    }
    io.stderr(`Written: ${String(written)}, failed: ${String(failed)}\n`);
    if (signal?.aborted) {
      io.stderr('Interrupted; unfinished output was removed\n');
      return 130;
    }
    return failed === 0 ? 0 : 1;
  } catch (error) {
    io.stderr(`${message(error)}\n`);
    if (!(error instanceof UsageError)) return 1;
    io.stderr('Run "hwvac --help".\n');
    return 2;
  }
}
