import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { motionLevels } from '../../src/adapters/ffmpeg-video.js';
import { probeMedia } from '../../src/adapters/ffprobe.js';
import { cachedLevels } from '../../src/adapters/level-cache.js';
import { FFMPEG, FFPROBE } from '../helpers/exec.js';
import { generateFixtures, type Fixture } from '../helpers/fixtures.js';

describe('level cache with a real analysis', () => {
  let directory = '';
  let fixtures: Fixture[] = [];

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac キャッシュ '));
    fixtures = await generateFixtures(directory);
  }, 120_000);

  afterAll(async () => {
    if (directory !== '') await rm(directory, { recursive: true, force: true });
  });

  it('returns the same levels from the cache as from the analysis, without analyzing again', async () => {
    const file = fixtures.find((f) => f.file.endsWith('no-audio.mp4'))?.file ?? '';
    const stream = (await probeMedia(file, FFPROBE)).videos[0];
    if (stream === undefined) throw new Error('no video stream');
    const cache = join(directory, 'cache');
    let analyses = 0;
    const analyze = async (): Promise<number[]> => {
      analyses++;
      return motionLevels(file, { ffmpeg: FFMPEG, fps: 30, startSeconds: stream.startTime });
    };
    const request = {
      file,
      kind: 'motion',
      params: { fps: 30, width: 400, blur: 9, stream: 0 },
    } as const;

    const first = await cachedLevels(request, analyze, { directory: cache });
    const second = await cachedLevels(request, analyze, { directory: cache });
    expect(first).toHaveLength(120);
    expect(second).toEqual(first);
    expect(analyses).toBe(1);
    expect((await readdir(cache)).filter((n) => n.endsWith('.levels'))).toHaveLength(1);

    // A different parameter is a different entry and is analyzed again.
    await cachedLevels({ ...request, params: { ...request.params, blur: 3 } }, analyze, {
      directory: cache,
    });
    expect(analyses).toBe(2);
  });
});
