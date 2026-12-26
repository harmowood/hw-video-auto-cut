import { runCapture } from './process.js';

/** Everything used by analysis, optional audio band filters, HTML previews and rendering. */
const REQUIRED_FILTERS = [
  'scale',
  'gblur',
  'format',
  'showinfo',
  'crop',
  'adelay',
  'atrim',
  'highpass',
  'lowpass',
  'trim',
  'setpts',
  'asetpts',
  'settb',
  'select',
  'split',
  'asplit',
  'apad',
  'afade',
  'astats',
  'atempo',
  'volume',
  'concat',
];
const REQUIRED_ENCODERS = ['libx264', 'aac'];

export interface ToolDiagnosis {
  readonly tool: 'ffmpeg' | 'ffprobe';
  readonly executable: string;
  readonly version?: string;
  readonly warnings: string[];
  readonly problems: string[];
}

function listedNames(output: string, flags: RegExp): Set<string> {
  const names = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const [marker, name] = line.trim().split(/\s+/);
    if (marker !== undefined && name !== undefined && flags.test(marker)) names.add(name);
  }
  return names;
}

/** Inspect installed tools without downloading anything or opening media. */
export async function diagnoseTool(
  tool: ToolDiagnosis['tool'],
  executable: string,
  capture = runCapture,
): Promise<ToolDiagnosis> {
  const warnings: string[] = [];
  const problems: string[] = [];
  let version: string | undefined;
  try {
    const banner = await capture(executable, ['-version']);
    version = new RegExp(`^${tool} version[ \t]+(\\S+)`, 'm').exec(banner)?.[1];
    const release = /^n?(\d+)\.(\d+)(?=$|[.\s+-])/.exec(version ?? '');
    if (version === undefined) {
      problems.push(`Output does not identify itself as ${tool}.`);
    } else if (release === null) {
      warnings.push('Cannot verify the minimum 6.1 version for this unnumbered build.');
    } else {
      const major = Number(release[1]);
      const minor = Number(release[2]);
      if (major < 6 || (major === 6 && minor < 1))
        problems.push('Version 6.1 or newer is required.');
    }
    if (tool === 'ffmpeg' && problems.length === 0) {
      const [encoders, filters, help] = await Promise.all([
        capture(executable, ['-hide_banner', '-encoders']),
        capture(executable, ['-hide_banner', '-filters']),
        capture(executable, ['-hide_banner', '-h', 'full']),
      ]);
      const availableEncoders = listedNames(encoders, /^[VAS][A-Z.]{5}$/);
      // FFmpeg 9.1 lists two flags (TS) where older releases list three (TSC).
      const availableFilters = listedNames(filters, /^[T.][S.][C.]?$/);
      for (const name of REQUIRED_ENCODERS) {
        if (!availableEncoders.has(name)) problems.push(`Missing encoder ${name}.`);
      }
      for (const name of REQUIRED_FILTERS) {
        if (!availableFilters.has(name)) problems.push(`Missing filter ${name}.`);
      }
      if (!/^\s*-fps_mode(?=\s|\[:[^\]\r\n]+\])/m.test(help))
        problems.push('Missing option -fps_mode.');
    }
  } catch (error) {
    problems.push(`Probe failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { tool, executable, ...(version === undefined ? {} : { version }), warnings, problems };
}
