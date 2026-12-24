export const PACKAGE_NAME = 'hw-video-auto-cut';
export const CLI_NAME = 'hwvac';

/** Text printed for `hwvac --help` while the tool is still pre-development. */
export function helpText(version: string): string {
  return [
    `${CLI_NAME} (${PACKAGE_NAME}) ${version}`,
    '',
    'Status: pre-development. Dry-run analysis is available; video export CLI is not implemented.',
    'See https://github.com/harmowood/hw-video-auto-cut',
    '',
    'Commands:',
    '  doctor [--ffmpeg <path>] [--ffprobe <path>]  Check installed media tools',
    '  cache clear     Remove analysis cache entries (HWVAC_CACHE_DIR overrides the directory)',
    '',
    'Dry run:',
    '  hwvac <file> --dry-run --motion-threshold 0.02 --audio-threshold 0.04',
    '  --mode motion|audio|combined|auto (default auto); --report json|html|edl (stdout); --drop-frame (29.97/59.94 EDL only)',
    '  --report-file <file> (write the report as UTF-8 to a new file instead of stdout)',
    '  --margin-before/--margin-after/--min-cut/--min-clip <seconds|ms|f>',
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
