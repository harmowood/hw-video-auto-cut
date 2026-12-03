export const PACKAGE_NAME = 'hw-video-auto-cut';
export const CLI_NAME = 'hwvac';

/** Text printed for `hwvac --help` while the tool is still pre-development. */
export function helpText(version: string): string {
  return [
    `${CLI_NAME} (${PACKAGE_NAME}) ${version}`,
    '',
    'Status: pre-development. Video analysis is available through the API; video processing CLI is not implemented.',
    'See https://github.com/harmowood/hw-video-auto-cut',
    '',
    'Commands:',
    '  cache clear     Remove analysis cache entries (HWVAC_CACHE_DIR overrides the directory)',
    '',
    'Options:',
    '  --help, -h       Show this help',
    '  --version, -v    Show the version',
  ].join('\n');
}
