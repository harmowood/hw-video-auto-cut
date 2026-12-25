import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { measureAudioPeaks } from '../../src/adapters/ffmpeg-audio-peaks.js';
import { FFMPEG, run } from '../helpers/exec.js';

let directory = '';
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'hwvac peaks 日本語 '));
});
afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

it('finds sound that a mono, low-rate or shortest-track check would miss', async () => {
  const file = join(directory, 'a.mka');
  // Track 1: 12 kHz, opposite in both channels, only after track 0 has ended.
  const tone = '0.5*gt(t,2)*sin(2*PI*12000*t)';
  await run(FFMPEG, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo:d=1'],
    ...['-f', 'lavfi', '-i', `aevalsrc=exprs='${tone}|-${tone}':s=48000:d=3`],
    ...['-map', '0', '-map', '1', '-map', '0', '-c:a', 'pcm_s16le', file],
  ]);
  const peaks = await measureAudioPeaks(file, 3, { ffmpeg: FFMPEG });
  expect(peaks).toEqual([-Infinity, expect.closeTo(-6, 0), -Infinity]);
  await expect(measureAudioPeaks(file, 4, { ffmpeg: FFMPEG })).rejects.toThrow();
});

it('finds sound after the format of a track changes midway', async () => {
  const parts = [
    ['anullsrc=r=44100:cl=mono:d=1', 'silent.aac'],
    ['sine=f=440:r=48000:d=1,volume=4,aformat=channel_layouts=stereo', 'tone.aac'],
  ].map(([source = '', name = '']) => ({ source, path: join(directory, name) }));
  for (const { source, path } of parts)
    await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', source, '-c:a', 'aac', path]);
  const file = join(directory, 'joined.aac');
  await writeFile(file, Buffer.concat(await Promise.all(parts.map(({ path }) => readFile(path)))));
  const [peak] = await measureAudioPeaks(file, 1, { ffmpeg: FFMPEG });
  expect(peak).toBeGreaterThan(-12);
});
