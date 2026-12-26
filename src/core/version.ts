export const PACKAGE_NAME = 'hw-video-auto-cut';
export const CLI_NAME = 'hwvac';

/** Text printed for `hwvac --help` while the tool is still pre-development. */
export function helpText(version: string): string {
  return [
    `${CLI_NAME} (${PACKAGE_NAME}) ${version}`,
    '',
    'Status: pre-development. Thresholds are not calibrated; check results with --dry-run first.',
    'See https://github.com/harmowood/hw-video-auto-cut',
    '',
    'Commands:',
    '  doctor [--ffmpeg <path>] [--ffprobe <path>]  Check installed media tools',
    '  cache clear     Remove analysis cache entries (HWVAC_CACHE_DIR overrides the directory)',
    '',
    'Cut (writes new videos; sources and existing files are never changed):',
    '  hwvac <file or folder> --motion-threshold 0.02 --audio-threshold 0.04',
    '  Output: auto-cut/<name>.cut.mp4 next to the source; --output-dir <folder>; --recursive',
    '  Accepts the analysis options below. --keep/--cut need a single file.',
    '',
    'Dry run:',
    '  hwvac <file> --dry-run --motion-threshold 0.02 --audio-threshold 0.04',
    '  --mode motion|audio|combined|auto (default auto); --report json|html|edl (stdout); --drop-frame (29.97/59.94 EDL only)',
    '  --report-file <file> (write the report as UTF-8 to a new file instead of stdout)',
    '  --margin-before/--margin-after/--min-cut/--min-clip <seconds|ms|f>',
    '  --removed-speed <2-64> (fast-forward removed parts instead of cutting)',
    '  --removed-audio speed|mute (sound of fast-forwarded parts, default speed)',
    '  --audio-stream <index>; --region <x,y,w,h fractions>; --width <pixels>; --blur <sigma>',
    '  --keep <start-end>; --cut <start-end> (repeatable; seconds, clocks or frames)',
    '  --audio-highpass <Hz>; --audio-lowpass <Hz> (analysis only, optional)',
    '  --parallel-analysis; --no-cache; --ffmpeg <path>; --ffprobe <path>',
    '  --config <json>; --profile live2d|commentary|game|talk (detection mode only)',
    '  Supply both thresholds in flags or config; example values are not calibrated defaults.',
    '',
    'Options:',
    '  --help, -h       Show this help',
    '  --version, -v    Show the version',
  ].join('\n');
}
