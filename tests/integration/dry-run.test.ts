import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeDryRun, parseDryRunArguments } from '../../src/cli/dry-run.js';
import { generateFixtures } from '../helpers/fixtures.js';
import { FFMPEG, FFPROBE } from '../helpers/exec.js';

let directory = '';
const file = (name: string) => join(directory, name);
const request = (name: string, extra: string[] = []) =>
  parseDryRunArguments([
    file(name),
    '--dry-run',
    '--motion-threshold',
    '0.02',
    '--audio-threshold',
    '0.04',
    '--ffmpeg',
    FFMPEG,
    '--ffprobe',
    FFPROBE,
    '--no-cache',
    ...extra,
  ]);
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'hwvac dry run 日本語 '));
  await generateFixtures(directory);
}, 120_000);
afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

describe('dry-run analysis and native reports', () => {
  it('produces bounded intervals and resolved settings without writing media', async () => {
    const path = file('tone-bursts.mp4');
    const before = await readFile(path);
    const files = await readdir(directory);
    const report = await analyzeDryRun(
      request('tone-bursts.mp4', [
        '--mode',
        'combined',
        '--margin-before',
        '200ms',
        '--min-cut',
        '0.1s',
      ]),
      '0.0.0',
    );
    expect(report.mode).toEqual({ requested: 'combined', used: 'combined' });
    expect(report.input.frames).toBe(120);
    expect(report.settings.margin_before_frames).toBe(6);
    expect(report.settings.min_cut_frames).toBe(3);
    expect(report.settings.cache_enabled).toBe(false);
    expect(report.settings.ffmpeg_version).toContain('ffmpeg version');
    expect(report.summary.kept_frames + report.summary.removed_frames).toBe(120);
    expect(report.kept.every((v) => v.end_frame <= 120)).toBe(true);
    expect(await readdir(directory)).toEqual(files);
    expect(await readFile(path)).toEqual(before);
  });

  it('reports auto fallback, crop coordinates and all-removed status', async () => {
    const report = await analyzeDryRun(
      request('half-moving.mp4', ['--region', '0,0,0.5,1']),
      '0.0.0',
    );
    expect(report.mode).toEqual({ requested: 'auto', used: 'motion' });
    expect(report.status).toBe('all_removed');
    expect(report.settings.crop_width).toBe(160);
    expect(report.warnings.map((v) => v.code)).toContain('audio-missing');
    expect(report.warnings.map((v) => v.code)).toContain('all-removed');
  });

  it('converts durations using the NTSC timebase', async () => {
    const report = await analyzeDryRun(
      request('ntsc-2997.mp4', ['--mode', 'motion', '--margin-after', '0.2s']),
      '0.0.0',
    );
    expect(report.timebase).toMatchObject({ num: 30000, den: 1001 });
    expect(report.settings.margin_after_frames).toBe(6);
  });

  it('refuses silent audio-only decisions and directory input', async () => {
    await expect(
      analyzeDryRun(request('silent-audio.mp4', ['--mode', 'audio']), '0.0.0'),
    ).rejects.toThrow('entirely silent');
    await expect(
      analyzeDryRun({ ...request('no-audio.mp4'), file: directory }, '0.0.0'),
    ).rejects.toThrow('regular');
  });
});
