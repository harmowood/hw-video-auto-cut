import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureAudioTracks } from '../../src/adapters/ffmpeg-audio-tracks.js';
import { probeMedia } from '../../src/adapters/ffprobe.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

const threshold = 1311;

describe('audio track measurement', () => {
  let directory = '';
  const file = (name: string) => join(directory, name);
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac tracks '));
  });
  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  const create = (inputs: string[], output: string) =>
    run(FFMPEG, [
      '-v',
      'error',
      ...inputs,
      ...['-map', '0:a', '-map', '1:a', '-c:a', 'pcm_s16le'],
      output,
    ]);
  const tone = (expression: string, seconds: number) => [
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${expression}':s=16000:d=${String(seconds)}`,
  ];

  it('reads past the end of a shorter track, also when the length is unknown', async () => {
    const source = file('lengths.mkv');
    await create([...tone('0', 1), ...tone('if(gte(t,2),0.5*sin(2*PI*440*t),0)', 4)], source);
    const { audios, durationSeconds } = await probeMedia(source, FFPROBE);
    expect(durationSeconds).toBeCloseTo(4, 1);
    for (const known of [{ durationSeconds: 4 }, {}]) {
      const levels = await measureAudioTracks(source, audios, {
        ffmpeg: FFMPEG,
        threshold,
        ...known,
      });
      expect(levels.map(({ index }) => index)).toEqual([0, 1]);
      expect(levels[0]).toMatchObject({ peak: 0, activeRatio: 0 });
      expect(levels[1]?.activeRatio).toBeCloseTo(0.5, 1);
    }
  });

  it('does not call tracks identical when they start at different times', async () => {
    const source = file('offset.mkv');
    const sound = tone('0.5*sin(2*PI*440*t)', 2);
    await create([...sound, '-itsoffset', '0.5', ...sound], source);
    const { audios, durationSeconds = NaN } = await probeMedia(source, FFPROBE);
    expect(audios[1]?.startTime).toBeCloseTo(0.5, 2);
    const levels = await measureAudioTracks(source, audios, {
      ffmpeg: FFMPEG,
      threshold,
      durationSeconds,
    });
    expect(levels[1]?.sameAs).toBeUndefined();
    expect(levels[1]?.activeRatio).toBeCloseTo(0.8, 1);
  });

  it('weights an incomplete last window by its length', async () => {
    const source = file('tail.wav');
    // One full window of 533 silent samples, then a single loud sample.
    await run(FFMPEG, [
      '-v',
      'error',
      ...tone('if(gte(n,533),0.9,0)', 1),
      '-af',
      'atrim=end_sample=534',
      source,
    ]);
    const { audios } = await probeMedia(source, FFPROBE);
    const [level] = await measureAudioTracks(source, audios, { ffmpeg: FFMPEG, threshold });
    expect(level?.peak).toBeGreaterThan(50000);
    expect(level?.activeRatio).toBeCloseTo(1 / 534, 5);
  });

  it('ends FFmpeg when interrupted', async () => {
    const source = file('long.wav');
    await run(FFMPEG, ['-v', 'error', ...tone('0', 600), source]);
    const { audios } = await probeMedia(source, FFPROBE);
    const controller = new AbortController();
    const measuring = measureAudioTracks(source, audios, {
      ffmpeg: FFMPEG,
      threshold,
      signal: controller.signal,
    });
    setTimeout(() => {
      controller.abort();
    }, 20);
    await expect(measuring).rejects.toThrow('abort');
  });
});
