import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { analyzeDryRun, parseDryRunArguments } from '../../src/cli/dry-run.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

let directory = '';
const file = (name: string) => join(directory, name);
const base = { ffmpeg: FFMPEG, sampleRate: 48000, channels: 1, fps: 30 };
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'hwvac bands '));
  for (const frequency of [50, 1000, 8000]) {
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${String(frequency)}:sample_rate=48000:duration=1`,
      '-c:a',
      'pcm_s16le',
      file(`${String(frequency)}.wav`),
    ]);
  }
  await run(FFMPEG, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=s=320x180:r=30:d=1',
    '-i',
    file('50.wav'),
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'pcm_s16le',
    file('low-tone.mkv'),
  ]);
}, 120_000);
afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});
const mean = (levels: number[]) => levels.slice(5, 25).reduce((sum, v) => sum + v, 0) / 20;

describe('audio band filtering on generated tones', () => {
  it('attenuates low/high tones while retaining a mid-band tone', async () => {
    for (const frequency of [50, 1000, 8000]) {
      const path = file(`${String(frequency)}.wav`);
      const raw = await audioLevels(path, base);
      const filtered = await audioLevels(path, { ...base, highpassHz: 300, lowpassHz: 3000 });
      expect(filtered).toHaveLength(raw.length);
      if (frequency === 1000) expect(mean(filtered)).toBeGreaterThan(mean(raw) * 0.7);
      else expect(mean(filtered)).toBeLessThan(mean(raw) * 0.2);
    }
  });

  it('keeps the unfiltered path and alignment behavior unchanged', async () => {
    const raw = await audioLevels(file('1000.wav'), base);
    expect(raw).toHaveLength(30);
    expect(raw.slice(5, 25).every((v) => v > 8180 && v < 8200)).toBe(true);
    const shifted = await audioLevels(file('1000.wav'), {
      ...base,
      highpassHz: 300,
      offsetSeconds: 0.5,
    });
    expect(shifted.slice(0, 15).every((v) => v === 0)).toBe(true);
    expect(shifted.slice(20, 40).every((v) => v > 1000)).toBe(true);
    expect(shifted).toHaveLength(45);
  });

  it('records analysis cutoffs and changes decisions without modifying media', async () => {
    const path = file('low-tone.mkv');
    const bytes = await readFile(path);
    const files = await readdir(directory);
    const args = [
      path,
      '--dry-run',
      '--mode',
      'audio',
      '--motion-threshold',
      '0.02',
      '--audio-threshold',
      '0.02',
      '--no-cache',
      '--ffmpeg',
      FFMPEG,
      '--ffprobe',
      FFPROBE,
    ];
    const raw = await analyzeDryRun(parseDryRunArguments(args), '0.0.0');
    const filtered = await analyzeDryRun(
      parseDryRunArguments([...args, '--audio-highpass', '300']),
      '0.0.0',
    );
    expect(raw.summary.kept_frames).toBe(30);
    expect(filtered.summary.kept_frames).toBe(0);
    expect(filtered.settings.audioHighpassHz).toBe(300);
    expect(filtered.settings.audioLowpassHz).toBeNull();
    expect(await readFile(path)).toEqual(bytes);
    expect(await readdir(directory)).toEqual(files);
    await expect(
      analyzeDryRun(parseDryRunArguments([...args, '--audio-highpass', '24000']), '0.0.0'),
    ).rejects.toThrow('Nyquist');
  });
});
