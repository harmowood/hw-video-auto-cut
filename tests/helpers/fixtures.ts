import { join } from 'node:path';
import { FIXTURE_FFMPEG, run } from './exec.js';

/**
 * Deterministic, rights-free test media generated with FFmpeg's lavfi sources.
 * Every clip is tiny (a few KB to tens of KB), so nothing is committed.
 *
 * Layout of the video in most fixtures: frames [0, 60) show a moving test
 * pattern and frames [60, 120) show a static gray picture (30 fps, 4 s).
 */
export interface Fixture {
  readonly file: string;
  readonly description: string;
  readonly videoStreams: number;
  readonly audioStreams: number;
  readonly durationSeconds: number;
}

const SIZE = '320x180';

/** 2 s of moving pattern followed by 2 s of static gray, as one video stream. */
function movingThenStatic(rate: string, seconds = 2): string[] {
  return [
    '-f',
    'lavfi',
    '-i',
    `testsrc2=s=${SIZE}:r=${rate}:d=${String(seconds)}`,
    '-f',
    'lavfi',
    '-i',
    `color=c=gray:s=${SIZE}:r=${rate}:d=${String(seconds)}`,
  ];
}

const CONCAT_VIDEO = '[0:v][1:v]concat=n=2:v=1:a=0[v]';
const H264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-crf', '34'];
const AAC = ['-c:a', 'aac', '-b:a', '64k'];

interface Recipe {
  readonly name: string;
  readonly description: string;
  readonly videoStreams: number;
  readonly audioStreams: number;
  readonly durationSeconds: number;
  readonly args: readonly string[];
}

const RECIPES: readonly Recipe[] = [
  {
    name: 'no-audio.mp4',
    description: 'Moving then static video, no audio track',
    videoStreams: 1,
    audioStreams: 0,
    durationSeconds: 4,
    args: [...movingThenStatic('30'), '-filter_complex', CONCAT_VIDEO, '-map', '[v]', ...H264],
  },
  {
    name: 'silent-audio.mp4',
    description: 'Moving then static video with an all-silent audio track',
    videoStreams: 1,
    audioStreams: 1,
    durationSeconds: 4,
    args: [
      ...movingThenStatic('30'),
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-filter_complex',
      CONCAT_VIDEO,
      '-map',
      '[v]',
      '-map',
      '2:a',
      '-t',
      '4',
      ...H264,
      ...AAC,
    ],
  },
  {
    name: 'tone-bursts.mp4',
    description:
      'Moving then static video; audio is a 440 Hz tone for 0-1 s and 3-4 s, silence for 1-3 s (audio and motion intentionally misaligned)',
    videoStreams: 1,
    audioStreams: 1,
    durationSeconds: 4,
    args: [
      ...movingThenStatic('30'),
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=4',
      '-filter_complex',
      `${CONCAT_VIDEO};[2:a]volume='if(between(t,1,3),0,0.5)':eval=frame[a]`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      ...H264,
      ...AAC,
    ],
  },
  {
    name: 'multi-audio.mkv',
    description: 'Static video with two audio tracks: track 0 silent, track 1 a continuous tone',
    videoStreams: 1,
    audioStreams: 2,
    durationSeconds: 2,
    args: [
      '-f',
      'lavfi',
      '-i',
      `color=c=gray:s=${SIZE}:r=30:d=2`,
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=880:sample_rate=48000:duration=2',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-map',
      '2:a',
      '-t',
      '2',
      ...H264,
      ...AAC,
    ],
  },
  {
    name: 'ntsc-2997.mp4',
    description: 'Moving then static video at 30000/1001 fps, no audio',
    videoStreams: 1,
    audioStreams: 0,
    durationSeconds: 4,
    args: [
      ...movingThenStatic('30000/1001'),
      '-filter_complex',
      CONCAT_VIDEO,
      '-map',
      '[v]',
      ...H264,
    ],
  },
  {
    name: 'vfr.mp4',
    description: 'Variable frame rate: every 4th and 5th frame of each group of 5 is dropped',
    videoStreams: 1,
    audioStreams: 0,
    durationSeconds: 4,
    args: [
      ...movingThenStatic('30'),
      '-filter_complex',
      `${CONCAT_VIDEO};[v]select='lt(mod(n,5),3)'[s]`,
      '-map',
      '[s]',
      '-fps_mode',
      'vfr',
      ...H264,
    ],
  },
  {
    name: 'half-moving.mp4',
    description:
      'Static gray picture; a moving test pattern covers only the right half (x 160-319) for the first 2 s; no audio',
    videoStreams: 1,
    audioStreams: 0,
    durationSeconds: 4,
    args: [
      '-f',
      'lavfi',
      '-i',
      `color=c=gray:s=${SIZE}:r=30:d=4`,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=160x180:r=30:d=2',
      '-filter_complex',
      "[0][1]overlay=x=160:enable='lt(t,2)'[v]",
      '-map',
      '[v]',
      ...H264,
    ],
  },
  {
    name: 'tiny.mp4',
    description: 'A 0.2 s clip (6 frames at 30 fps), no audio',
    videoStreams: 1,
    audioStreams: 0,
    durationSeconds: 0.2,
    args: ['-f', 'lavfi', '-i', `testsrc2=s=${SIZE}:r=30:d=0.2`, ...H264],
  },
];

/** Generate every fixture into `directory` and describe what was created. */
export async function generateFixtures(directory: string): Promise<Fixture[]> {
  const fixtures: Fixture[] = [];
  for (const recipe of RECIPES) {
    const file = join(directory, recipe.name);
    await run(FIXTURE_FFMPEG, ['-v', 'error', '-y', ...recipe.args, file]);
    fixtures.push({
      file,
      description: recipe.description,
      videoStreams: recipe.videoStreams,
      audioStreams: recipe.audioStreams,
      durationSeconds: recipe.durationSeconds,
    });
  }
  return fixtures;
}
