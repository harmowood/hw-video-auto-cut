import { parseArgs } from 'node:util';
import { diagnoseTool } from '../adapters/ffmpeg-doctor.js';

export async function runDoctor(args: string[]): Promise<number> {
  let ffmpeg: string;
  let ffprobe: string;
  try {
    const { values } = parseArgs({
      args,
      options: {
        ffmpeg: { type: 'string', multiple: true },
        ffprobe: { type: 'string', multiple: true },
      },
    });
    if ((values.ffmpeg?.length ?? 0) > 1 || (values.ffprobe?.length ?? 0) > 1)
      throw new Error('Specify each executable path at most once.');
    const explicit = (
      flag: string | undefined,
      env: string | undefined,
      fallback: string,
    ): string => {
      const path = flag ?? env;
      if (path === undefined) return fallback;
      if (path.trim() === '') throw new Error(`Executable path for ${fallback} cannot be empty.`);
      return path;
    };
    ffmpeg = explicit(values.ffmpeg?.[0], process.env['HWVAC_FFMPEG'], 'ffmpeg');
    ffprobe = explicit(values.ffprobe?.[0], process.env['HWVAC_FFPROBE'], 'ffprobe');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }

  const results = await Promise.all([
    diagnoseTool('ffmpeg', ffmpeg),
    diagnoseTool('ffprobe', ffprobe),
  ]);
  for (const result of results) {
    const status = result.problems.length === 0 ? 'OK' : 'FAIL';
    console.log(
      `${status} ${result.tool} (${result.executable})${result.version === undefined ? '' : ` ${result.version}`}`,
    );
    for (const warning of result.warnings) console.error(`Warning: ${warning}`);
    for (const problem of result.problems) console.error(problem);
  }
  if (results.every((result) => result.problems.length === 0)) return 0;
  console.error(
    'Install FFmpeg and ffprobe 6.1 or newer with libx264, AAC and the required filters. Add them to PATH or pass --ffmpeg and --ffprobe explicitly.',
  );
  return 1;
}
