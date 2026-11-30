import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { motionLevels } from '../../src/adapters/ffmpeg-video.js';
import { probeMedia } from '../../src/adapters/ffprobe.js';
import { chromaShift, regionToCrop, type Region } from '../../src/core/region.js';
import { makeSaneTimebase, rationalToFloat } from '../../src/core/timebase.js';
import { FFMPEG, FFPROBE } from '../helpers/exec.js';
import { generateFixtures, type Fixture } from '../helpers/fixtures.js';

/**
 * Exact comparison with Auto-Editor, opt-in. Set HWVAC_REFERENCE to an Auto-Editor 31.11.0 binary
 * built from commit 5a4a5ee (docs/comparison-auto-editor.md) and point HWVAC_FFMPEG / HWVAC_FFPROBE
 * at FFmpeg n9.1 (the version that binary links); exact equality was only observed with that pair.
 * Test media is generated with HWVAC_FIXTURE_FFMPEG (default: HWVAC_FFMPEG), which needs libx264.
 */
const reference = process.env['HWVAC_REFERENCE'];

describe.skipIf(reference === undefined)('exact comparison with Auto-Editor 31.11.0', () => {
  let directory = '';
  let fixtures: Fixture[] = [];
  const file = (name: string): string => {
    const found = fixtures.find((f) => f.file.endsWith(name));
    if (found === undefined) throw new Error(`missing fixture ${name}`);
    return found.file;
  };

  const referenceLevels = (input: string, edit: string, tb: string): number[] =>
    execFileSync(
      reference ?? '',
      ['levels', input, '--edit', edit, '--display', 'd16', '--no-cache', '-tb', tb],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
      .split('\n')
      .filter((line) => /^\d+$/.test(line))
      .map(Number);

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac ref '));
    fixtures = await generateFixtures(directory);
  }, 120_000);

  afterAll(async () => {
    if (directory !== '') await rm(directory, { recursive: true, force: true });
  });

  for (const name of ['no-audio.mp4', 'ntsc-2997.mp4', 'vfr.mp4']) {
    it(`motion levels equal Auto-Editor's for ${name}`, async () => {
      const info = await probeMedia(file(name), FFPROBE);
      const tb = makeSaneTimebase(info.videos[0]?.avgFrameRate);
      const mine = await motionLevels(file(name), {
        ffmpeg: FFMPEG,
        fps: rationalToFloat(tb),
        startSeconds: info.videos[0]?.startTime ?? 0,
      });
      expect(mine).toEqual(
        referenceLevels(file(name), 'motion', `${String(tb.num)}/${String(tb.den)}`),
      );
    });
  }

  const regions: readonly Region[] = [
    { x: 0.5, y: 0, w: 0.5, h: 1 },
    { x: 0, y: 0, w: 0.5, h: 1 },
    { x: 0.3, y: 0.2, w: 0.45, h: 0.55 },
    { x: 0.333, y: 0.111, w: 0.501, h: 0.777 },
  ];
  for (const region of regions) {
    it(`motion levels in region ${JSON.stringify(region)} equal Auto-Editor's`, async () => {
      const name = 'half-moving.mp4';
      const stream = (await probeMedia(file(name), FFPROBE)).videos[0];
      if (stream === undefined) throw new Error('no video stream');
      const mine = await motionLevels(file(name), {
        ffmpeg: FFMPEG,
        fps: 30,
        startSeconds: stream.startTime,
        crop: regionToCrop(stream, region, chromaShift(stream.pixFmt)),
      });
      const edit = `motion:x=${String(region.x)},y=${String(region.y)},w=${String(region.w)},h=${String(region.h)}`;
      expect(mine).toEqual(referenceLevels(file(name), edit, '30/1'));
    });
  }

  it("audio levels equal Auto-Editor's for tone-bursts.mp4", async () => {
    const audio = (await probeMedia(file('tone-bursts.mp4'), FFPROBE)).audios[0];
    if (audio === undefined) throw new Error('no audio stream');
    const mine = await audioLevels(file('tone-bursts.mp4'), {
      ffmpeg: FFMPEG,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      fps: 30,
    });
    expect(mine).toEqual(referenceLevels(file('tone-bursts.mp4'), 'audio', '30'));
  });
});
