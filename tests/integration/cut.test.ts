import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probeMedia, probeVideoFrameCount } from '../../src/adapters/ffprobe.js';
import { runCutCli } from '../../src/cli/cut.js';
import { analyzeDryRun, parseDryRunArguments } from '../../src/cli/dry-run.js';
import { generateFixtures } from '../helpers/fixtures.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

const analysis = [
  '--motion-threshold',
  '0.02',
  '--audio-threshold',
  '0.04',
  '--ffmpeg',
  FFMPEG,
  '--ffprobe',
  FFPROBE,
  '--no-cache',
];

describe('cut command with real tools', () => {
  let directory = '';
  const file = (name: string) => join(directory, name);
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac cut 日本語 '));
    await generateFixtures(directory);
  }, 120_000);
  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  const cut = async (args: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const status = await runCutCli([...args, ...analysis], '0.0.0', {
      stdout: (text) => void out.push(text),
      stderr: (text) => void err.push(text),
    });
    return { status, out: out.join(''), err: err.join('') };
  };

  it('writes exactly the frames that the dry-run keeps and leaves the source unchanged', async () => {
    const source = file('tone-bursts.mp4');
    const before = await readFile(source);
    const mode = ['--mode', 'audio'];
    const report = await analyzeDryRun(
      parseDryRunArguments([source, '--dry-run', ...mode, ...analysis]),
      '0.0.0',
    );
    expect(report.status).toBe('ok');
    const result = await cut([source, ...mode]);
    expect(result).toMatchObject({ status: 0 });
    const output = join(directory, 'auto-cut', 'tone-bursts.cut.mp4');
    expect(result.out.trim()).toContain('tone-bursts.cut.mp4');
    const media = await probeMedia(output, FFPROBE);
    expect(media.audios).toHaveLength(1);
    expect(await probeVideoFrameCount(output, 30, media.videos[0]?.startTime ?? 0, FFPROBE)).toBe(
      report.summary.kept_frames,
    );
    expect(await readFile(source)).toEqual(before);
    expect((await cut([source, ...mode])).status).toBe(1);
  });

  it('cuts a 60 fps Matroska recording with millisecond timestamps', async () => {
    const source = file('録画 60fps.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=60:d=2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      source,
    ]);
    const result = await cut([
      source,
      '--mode',
      'motion',
      '--cut',
      '0.5-1',
      '--output-dir',
      file('out'),
    ]);
    expect(result.err).not.toContain('Failed');
    expect(result.status).toBe(0);
    const media = await probeMedia(join(file('out'), '録画 60fps.cut.mp4'), FFPROBE);
    expect(media.durationSeconds).toBeCloseTo(1.5, 1);
  });

  it('refuses a variable-frame-rate source without leaving files', async () => {
    const result = await cut([
      file('vfr.mp4'),
      '--mode',
      'motion',
      '--output-dir',
      file('vfr-out'),
    ]);
    expect(result.status).toBe(1);
    expect(result.err).toContain('CFR');
    expect(await readdir(directory)).not.toContain('vfr-out');
  });
});
