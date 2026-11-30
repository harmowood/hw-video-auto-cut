import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Path of the FFmpeg binary; override with HWVAC_FFMPEG. */
export const FFMPEG = process.env['HWVAC_FFMPEG'] ?? 'ffmpeg';
/**
 * FFmpeg used only to generate test media (it needs libx264). Defaults to FFMPEG; set
 * HWVAC_FIXTURE_FFMPEG when the analysis FFmpeg is a build without libx264.
 */
export const FIXTURE_FFMPEG = process.env['HWVAC_FIXTURE_FFMPEG'] ?? FFMPEG;
/** Path of the ffprobe binary; override with HWVAC_FFPROBE. */
export const FFPROBE = process.env['HWVAC_FFPROBE'] ?? 'ffprobe';

/** Run a program with an argument array (no shell) and return its stdout. */
export async function run(file: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync(file, [...args], {
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

/** True when both ffmpeg and ffprobe can be started. */
export async function toolsAvailable(): Promise<boolean> {
  try {
    await run(FFMPEG, ['-version']);
    await run(FFPROBE, ['-version']);
    return true;
  } catch {
    return false;
  }
}
