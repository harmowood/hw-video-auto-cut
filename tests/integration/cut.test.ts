import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probeMedia, probeVideoFrameCount } from '../../src/adapters/ffprobe.js';
import { runCutCli } from '../../src/cli/cut.js';
import { analyzeDryRun, parseDryRunArguments, runDryRunCli } from '../../src/cli/dry-run.js';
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

  it('describes every audio track when cutting and in a dry-run', async () => {
    const source = file('tracks.mkv');
    // Mix (tone throughout), voice (tone for half a second), a copy of the mix, a short silent track.
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('no-audio.mp4'),
      '-f',
      'lavfi',
      '-i',
      'sine=f=440:r=48000:d=4,volume=4',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc='if(between(t,1,1.5),0.5*sin(2*PI*440*t),0)':s=44100:d=4",
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo:d=1',
      ...['0:v', '1:a', '2:a', '1:a', '3:a'].flatMap((stream) => ['-map', stream]),
      '-c:v',
      'copy',
      '-c:a',
      'pcm_s16le',
      '-metadata:s:a:1',
      'title=マイク',
      source,
    ]);
    const args = ['--mode', 'audio', '--audio-stream', '1'];
    const result = await cut([source, ...args, '--output-dir', file('tracks-out')]);
    expect(result.status).toBe(0);
    const listed =
      /^ {2}([* ]) (\d)( "[^"]+")?: (silent|peak (\S+) dB, .* (\S+)% of the time)(.*)$/gm;
    const tracks = [...result.err.matchAll(listed)];
    expect(tracks.map((match) => [match[1], match[2], match[3], match[7]])).toEqual([
      [' ', '0', undefined, ''],
      ['*', '1', ' "マイク"', ''],
      [' ', '2', undefined, ', same sound as track 0'],
      [' ', '3', undefined, ''],
    ]);
    expect(Number(tracks[1]?.[5])).toBeCloseTo(-6, 0);
    expect(tracks.map((match) => Math.round(Number(match[6] ?? '0')))).toEqual([
      100,
      expect.toSatisfy((value: number) => value >= 12 && value <= 14),
      100,
      0,
    ]);

    const err: string[] = [];
    const status = await runDryRunCli([source, '--dry-run', ...args, ...analysis], '0.0.0', {
      stdout: () => undefined,
      stderr: (text) => void err.push(text),
    });
    expect(status).toBe(0);
    expect([...err.join('').matchAll(listed)].map((match) => match[0])).toEqual(
      tracks.map((match) => match[0]),
    );
  });

  it('fast-forwards still parts of a recording with silent tracks, as the dry-run reports', async () => {
    const source = file('silent-tracks.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=30:d=4',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo:d=4',
      ...['0:v', '1:a', '1:a'].flatMap((stream) => ['-map', stream]),
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-output_ts_offset',
      '0.5',
      source,
    ]);
    const args = ['--removed-speed', '8', '--cut', '1-3'];
    const report = await analyzeDryRun(
      parseDryRunArguments([source, '--dry-run', ...args, ...analysis]),
      '0.0.0',
    );
    expect(report.mode.used).toBe('motion');
    // FFmpeg subtracts the start of the file from its times, which must not shift the frames.
    expect((await probeMedia(source, FFPROBE)).startTime).toBeGreaterThan(0.4);
    expect(report.input.frames).toBe(120);
    expect(report.kept[0]).toMatchObject({ start_frame: 1, end_frame: 30 }); // Frame 0 has no motion.
    expect(report.removed).toContainEqual(expect.objectContaining({ start_frame: 30 }));
    const result = await cut([source, ...args, '--output-dir', file('fast-out')]);
    expect(result.err).toContain('[silent-audio-omitted]');
    expect(result.status).toBe(0);
    const output = join(file('fast-out'), 'silent-tracks.cut.mp4');
    const media = await probeMedia(output, FFPROBE);
    expect(media.audios).toHaveLength(0);
    const frames = await probeVideoFrameCount(output, 30, 0, FFPROBE);
    expect(frames).toBe(report.summary.output_frames);
    expect(frames).toBeGreaterThan(report.summary.kept_frames);
  });

  it('fast-forwards a source with sound and keeps its audio track', async () => {
    const args = [file('tone-bursts.mp4'), '--mode', 'audio', '--removed-speed', '8'];
    const report = await analyzeDryRun(
      parseDryRunArguments([...args, '--dry-run', ...analysis]),
      '0.0.0',
    );
    expect(report.settings['removed_audio']).toBe('speed');
    const result = await cut([...args, '--output-dir', file('sound-out')]);
    expect(result).toMatchObject({ status: 0 });
    expect(result.err).toContain('[removed-audio]');
    const output = join(file('sound-out'), 'tone-bursts.cut.mp4');
    expect((await probeMedia(output, FFPROBE)).audios).toHaveLength(1);
    expect(await probeVideoFrameCount(output, 30, 0, FFPROBE)).toBe(report.summary.output_frames);
  });

  it('mutes the fast-forwarded parts of a chosen track among several', async () => {
    const source = file('two-tracks.mkv');
    await run(FFMPEG, [
      ...['-v', 'error', '-i', file('tone-bursts.mp4'), '-f', 'lavfi', '-i'],
      ...['anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a', '-map', '0:a'],
      ...['-shortest', '-c:v', 'copy', '-c:a', 'pcm_s16le', source],
    ]);
    const args = [source, '--mode', 'audio', '--audio-stream', '1', '--removed-speed', '8'];
    const result = await cut([
      ...args,
      ...['--removed-audio', 'mute', '--output-dir', file('mute-out')],
    ]);
    expect(result).toMatchObject({ status: 0 });
    expect(result.err).toContain('* 1');
    expect(result.err).toContain('[removed-audio] The fast-forwarded parts are muted.');
    const media = await probeMedia(join(file('mute-out'), 'two-tracks.cut.mp4'), FFPROBE);
    expect(media.audios).toHaveLength(1);
  });

  // Windows limits ordinary paths to 260 characters unless a program opts out of it.
  it('finds, analyzes and cuts videos whose paths are longer than 260 characters', async () => {
    const root = file('long');
    const folder = join(
      root,
      ...Array<string>(6).fill('とても長い フォルダー名 '.repeat(4).trim()),
    );
    await mkdir(folder, { recursive: true });
    const source = join(folder, '録画 1.mp4');
    expect(source.length).toBeGreaterThan(300);
    await copyFile(file('tone-bursts.mp4'), source);
    await link(source, join(folder, '録画 2.mp4'));
    const before = await readFile(source);
    const mode = ['--mode', 'audio'];

    // The second name is the same file, so only the first is cut.
    const first = await cut([root, '--recursive', ...mode]);
    expect(first.err).toContain('Written: 1, failed: 1');
    const outputFolder = join(root, 'auto-cut', relative(root, folder));
    const output = join(outputFolder, '録画 1.cut.mp4');
    expect((await probeMedia(output, FFPROBE)).audios).toHaveLength(1);
    expect(await readdir(outputFolder)).toEqual(['録画 1.cut.mp4']);

    // The existing output is found again, and generated files are not taken as inputs.
    const second = await cut([root, '--recursive', ...mode]);
    expect(second.err).toContain('Written: 0, failed: 2');
    expect(second.err).toContain('already exists');

    const mirrored = file('long-out');
    expect(
      (await cut([source, ...mode, '--output-dir', join(mirrored, 'x'.repeat(240))])).status,
    ).toBe(0);
    const preview = join(folder, 'plan.html');
    const status = await runDryRunCli(
      [source, '--dry-run', ...mode, '--report', 'html', '--report-file', preview, ...analysis],
      '0.0.0',
      { stdout: () => undefined, stderr: () => undefined },
    );
    expect(status).toBe(0);
    expect(await readFile(preview, 'utf8')).toContain('data:image/jpeg');
    expect(await readFile(source)).toEqual(before);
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
