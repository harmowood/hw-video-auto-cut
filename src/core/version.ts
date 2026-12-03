export const PACKAGE_NAME = 'hw-video-auto-cut';
export const CLI_NAME = 'hwvac';

/** Text printed for `hwvac --help` while the tool is still pre-development. */
export function helpText(version: string): string {
  return [
    `${CLI_NAME} (${PACKAGE_NAME}) ${version}`,
    '',
    'Status: pre-development. No video processing is implemented yet.',
    'See https://github.com/harmowood/hw-video-auto-cut',
    '',
    'Commands:',
    '  doctor [--ffmpeg <path>] [--ffprobe <path>]  Check installed media tools',
    '',
    'Options:',
    '  --help, -h       Show this help',
    '  --version, -v    Show the version',
  ].join('\n');
}
