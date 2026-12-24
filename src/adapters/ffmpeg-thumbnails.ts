import { probeMedia } from './ffprobe.js';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { framesToSeconds, type Report } from '../report/report.js';
import { thumbnailFrames, type BoundaryImage } from '../report/html.js';

const execute = promisify(execFile);

/** Seek locally and extract one small JPEG for each sampled cut boundary. */
export async function captureBoundaryImages(
  report: Report,
  file: string,
  ffmpeg: string,
  ffprobe = 'ffprobe',
): Promise<BoundaryImage[]> {
  const images: BoundaryImage[] = [];
  const frames = thumbnailFrames(report);
  if (frames.length === 0) return images;
  const media = await probeMedia(resolve(file), ffprobe);
  const offset = (media.videos[0]?.startTime ?? 0) - (media.startTime ?? 0);
  for (const frame of frames) {
    const { stdout } = await execute(
      ffmpeg,
      [
        '-v',
        'error',
        '-nostdin',
        '-ss',
        String(offset + framesToSeconds(frame, report.timebase)),
        '-i',
        resolve(file),
        '-map',
        '0:v:0',
        '-frames:v',
        '1',
        '-vf',
        'scale=240:-2',
        '-c:v',
        'mjpeg',
        '-threads',
        '1',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { encoding: 'buffer', maxBuffer: 2 * 1024 * 1024, windowsHide: true },
    );
    if (stdout.length > 0) images.push({ frame, jpeg: stdout });
  }
  return images;
}
