import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { detectMedia } from '../../src/detection/media.js';
import { parseThreshold } from '../../src/core/units.js';
import { generateFixtures } from '../helpers/fixtures.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

const options = {
  cache: { enabled: false },
  ffmpeg: FFMPEG,
  ffprobe: FFPROBE,
  motionThreshold: parseThreshold('0.02'),
  audioThreshold: parseThreshold('0.04'),
};

describe('media detection', () => {
  let directory = '';
  const file = (name: string) => join(directory, name);
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac モード '));
    await generateFixtures(directory);
  }, 120_000);
  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it('combines the moving and audible regions and preserves the source', async () => {
    const path = file('tone-bursts.mp4');
    const before = await readFile(path);
    const motion = await detectMedia(path, { ...options, mode: 'motion' });
    const audio = await detectMedia(path, { ...options, mode: 'audio' });
    const combined = await detectMedia(path, { ...options, mode: 'auto' });
    expect(combined.effectiveMode).toBe('combined');
    expect(combined.mask).toEqual(
      Array.from({ length: Math.max(motion.mask.length, audio.mask.length) }, (_, i) =>
        Boolean(motion.mask[i] || audio.mask[i]),
      ),
    );
    expect(combined.mask.slice(95, 115).every(Boolean)).toBe(true);
    expect(motion.mask.slice(95, 115).some(Boolean)).toBe(false);
    expect(await readFile(path)).toEqual(before);
  });

  it('falls back for absent and silent audio and refuses silent audio-only cuts', async () => {
    expect(
      (await detectMedia(file('no-audio.mp4'), { ...options, mode: 'auto' })).warnings[0]?.code,
    ).toBe('audio-missing');
    expect(
      (await detectMedia(file('silent-audio.mp4'), { ...options, mode: 'auto' })).effectiveMode,
    ).toBe('motion');
    await expect(
      detectMedia(file('silent-audio.mp4'), { ...options, mode: 'audio' }),
    ).rejects.toThrow('entirely silent');
  });

  it('selects an audio track explicitly, rejects invalid indexes, and reports continuous audio', async () => {
    const path = file('multi-audio.mkv');
    expect(
      (await detectMedia(path, { ...options, mode: 'auto', audioStream: 0 })).effectiveMode,
    ).toBe('motion');
    const tone = await detectMedia(path, { ...options, mode: 'auto', audioStream: 1 });
    expect(tone.audioStream).toBe(1);
    expect(tone.effectiveMode).toBe('combined');
    expect(tone.warnings[0]?.code).toBe('continuous-audio');
    for (const audioStream of [-1, 0.5, 2]) {
      await expect(detectMedia(path, { ...options, mode: 'auto', audioStream })).rejects.toThrow();
    }
  });

  it('bounds long audio to decoded video frames in all audio-dependent modes', async () => {
    const path = file('long-audio.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('no-audio.mp4'),
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=6',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-c:a',
      'pcm_s16le',
      path,
    ]);
    for (const mode of ['audio', 'combined', 'auto'] as const) {
      const result = await detectMedia(path, { ...options, mode, marginBefore: 6, marginAfter: 6 });
      expect(result.frameCount).toBe(120);
      expect(result.mask).toHaveLength(120);
      expect(result.kept).toEqual([{ start: 0, end: 120 }]);
    }
  });

  it('uses the same timebase extent for VFR timestamp probing and motion decoding', async () => {
    const path = file('vfr-audio.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('vfr.mp4'),
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=6',
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-c:a',
      'pcm_s16le',
      path,
    ]);
    const motion = await detectMedia(path, { ...options, mode: 'motion' });
    const audio = await detectMedia(path, { ...options, mode: 'audio' });
    expect(audio.frameCount).toBe(motion.frameCount);
    expect(audio.kept.every(({ end }) => end <= motion.frameCount)).toBe(true);
  });

  it('reuses real motion and audio cache entries across decision changes', async () => {
    const cache = { directory: file('analysis-cache') };
    const first = await detectMedia(file('tone-bursts.mp4'), {
      ...options,
      cache,
      mode: 'combined',
    });
    const entries = await readdir(cache.directory);
    expect(entries.filter((name) => name.endsWith('.levels'))).toHaveLength(2);
    const changed = {
      ...options,
      mode: 'combined' as const,
      motionThreshold: parseThreshold('0.9'),
      marginBefore: 3,
    };
    const cached = await detectMedia(file('tone-bursts.mp4'), { ...changed, cache });
    const uncached = await detectMedia(file('tone-bursts.mp4'), changed);
    expect(cached).toEqual(uncached);
    expect(cached.frameCount).toBe(first.frameCount);
    expect(await readdir(cache.directory)).toEqual(entries);
  });

  it('trims audio that starts before the video origin', async () => {
    const levels = await audioLevels(file('tone-bursts.mp4'), {
      ffmpeg: FFMPEG,
      fps: 30,
      sampleRate: 48000,
      channels: 1,
      offsetSeconds: -1,
    });
    expect(levels.slice(10, 45).every((v) => v < options.audioThreshold)).toBe(true);
    expect(levels.slice(70, 85).every((v) => v >= options.audioThreshold)).toBe(true);
    expect(levels.length).toBeGreaterThanOrEqual(90);
    expect(levels.length).toBeLessThanOrEqual(92);
  });

  it('passes the selected rectangle to motion analysis', async () => {
    const result = await detectMedia(file('half-moving.mp4'), {
      ...options,
      mode: 'motion',
      region: { x: 0, y: 0, w: 0.5, h: 1 },
    });
    expect(result.kept).toEqual([]);
    expect(result.crop?.width).toBe(160);
  });

  it('aligns delayed audio to the video timeline', async () => {
    const path = file('offset.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('tone-bursts.mp4'),
      '-itsoffset',
      '0.5',
      '-i',
      file('tone-bursts.mp4'),
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c',
      'copy',
      path,
    ]);
    const result = await detectMedia(path, { ...options, mode: 'audio' });
    expect(result.mask.slice(0, 10).some(Boolean)).toBe(false);
    expect(result.mask.slice(20, 35).every(Boolean)).toBe(true);
    expect(result.mask.slice(65, 90).some(Boolean)).toBe(false);
    expect((await detectMedia(path, { ...options, mode: 'motion' })).effectiveMode).toBe('motion');
  });
});
