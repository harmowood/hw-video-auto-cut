import { mkdtemp, rm } from 'node:fs/promises';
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
