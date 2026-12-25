// Derived from Auto-Editor 31.11.0 (commit 5a4a5ee992eb45afaebbdc798ef7cfebd180c33f), src/analyze/motion.nim (`motionness`).
// Upstream license: Unlicense (public domain). See THIRD_PARTY_NOTICES.md.
// Changes: Re-implemented: FFmpeg runs as a CLI child process instead of libav, and the frame difference is computed in TypeScript.
import { spawn } from 'node:child_process';
import type { CropRect } from '../core/region.js';
import { roundHalfAwayFromZero, toUnorm16 } from '../core/units.js';

export interface MotionOptions {
  readonly ffmpeg?: string;
  /** Index among the video streams. */
  readonly videoStream?: number;
  /** Analysis width in pixels (Auto-Editor default 400). */
  readonly width?: number;
  /** Gaussian blur sigma (Auto-Editor default 9; 0 disables the blur). */
  readonly blur?: number;
  /** Timebase in frames per second (the analysis frame rate). */
  readonly fps: number;
  /** Start time of the video stream in seconds, subtracted from every frame time. */
  readonly startSeconds?: number;
  /**
   * Analyze only this part of the picture (from `regionToCrop`). It is cropped before the scale,
   * so the region gets the full analysis width.
   */
  readonly crop?: CropRect | undefined;
}

const SHOWINFO_SIZE = /\ss:(\d+)x(\d+)\s/;
const SHOWINFO_PTS = /\sn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:(\S+)/;

/** Number of bytes that differ between two equally sized buffers. */
function countDifferent(a: Buffer, b: Buffer): number {
  let count = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++;
  return count;
}

/**
 * Motion levels (Unorm16 integers, one per timebase frame), reproducing Auto-Editor's
 * `motion` analysis: scale to `width`, convert to gray, blur, and count the pixels that differ
 * from the previous frame. See docs/adr/0001-port-scope-and-data-flow.md.
 *
 * FFmpeg runs as a child process (no shell). Raw gray frames arrive on stdout; per-frame times
 * come from `showinfo` on stderr. Frames are never kept beyond the previous one.
 */
export async function motionLevels(file: string, options: MotionOptions): Promise<number[]> {
  const {
    ffmpeg = 'ffmpeg',
    videoStream = 0,
    width = 400,
    blur = 9,
    fps,
    startSeconds = 0,
  } = options;
  const { crop } = options;
  const chain: string[] = [];
  if (crop !== undefined) {
    chain.push(`crop=${[crop.width, crop.height, crop.x, crop.y].map(String).join(':')}`);
  }
  chain.push(`scale=${String(width)}:-1`, 'format=gray');
  if (blur > 0) chain.push(`gblur=sigma=${String(blur)}`);
  chain.push('showinfo');
  const args = [
    '-v',
    'info',
    '-nostats',
    // Keep the times that ffprobe reports. By default FFmpeg subtracts the start of the file (not 0
    // when, for example, AAC audio in MKV starts 21 ms before the video), which shifts every decision.
    '-copyts',
    '-i',
    file,
    '-map',
    `0:v:${String(videoStream)}`,
    '-vf',
    chain.join(','),
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    'pipe:1',
  ];

  return new Promise<number[]>((resolve, reject) => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const times: number[] = [];
    const levels: number[] = [];
    let frameSize = 0;
    let pending = Buffer.alloc(0);
    let previous: Buffer | undefined;
    let stderrText = '';
    let stderrTail = '';

    const drain = (): void => {
      while (frameSize > 0 && pending.length >= frameSize) {
        const frame = Buffer.from(pending.subarray(0, frameSize));
        pending = pending.subarray(frameSize);
        levels.push(
          previous === undefined ? 0 : toUnorm16(countDifferent(previous, frame) / frameSize),
        );
        previous = frame;
      }
    };

    child.on('error', reject);
    child.stderr.on('data', (chunk: Buffer) => {
      stderrText = (stderrText + chunk.toString('utf8')).slice(-4000);
      stderrTail += chunk.toString('utf8');
      const lines = stderrTail.split(/\r?\n/);
      stderrTail = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.includes('Parsed_showinfo')) continue;
        const pts = SHOWINFO_PTS.exec(line);
        if (pts === null) continue;
        times.push(Number(pts[1]));
        if (frameSize === 0) {
          const size = SHOWINFO_SIZE.exec(line);
          if (size !== null) {
            frameSize = Number(size[1]) * Number(size[2]);
            drain();
          }
        }
      }
    });
    child.stdout.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      drain();
    });
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg exited with code ${String(code)}: ${stderrText.slice(-1000)}`));
        return;
      }
      if (times.length !== levels.length) {
        reject(
          new Error(
            `Frame count mismatch: ${String(levels.length)} frames, ${String(times.length)} timestamps`,
          ),
        );
        return;
      }
      // Place each level at its frame index; indexes skipped by variable-frame-rate video repeat
      // the previous level (Auto-Editor's gap fill).
      const result: number[] = [];
      let previousIndex = -1;
      levels.forEach((level, i) => {
        const index = roundHalfAwayFromZero(((times[i] ?? 0) - startSeconds) * fps);
        for (let k = 0; k < index - previousIndex; k++) result.push(level);
        previousIndex = index;
      });
      resolve(result);
    });
  });
}
