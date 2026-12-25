import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probeMedia, probeVideoTiming } from '../../src/adapters/ffprobe.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

describe('video timing', () => {
  let directory = '';
  const file = (name: string) => join(directory, name);
  const create = (name: string, filter: string) =>
    run(FFMPEG, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      filter,
      '-fps_mode',
      'passthrough',
      '-c:v',
      'libx264',
      '-bf',
      '3',
      file(name),
    ]);
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac timing '));
  });
  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('keeps frame order with B-frames when decoding on several threads', async () => {
    await create('gap.mkv', "testsrc2=s=320x180:r=30:d=4,select='not(eq(n,50))'");
    const start = (await probeMedia(file('gap.mkv'), FFPROBE)).videos[0]?.startTime ?? NaN;
    expect(await probeVideoTiming(file('gap.mkv'), 30, start, FFPROBE)).toEqual({
      frameCount: 120,
      constantFrameRate: false,
      onFrameGrid: true,
      missingFrames: 1,
    });
  });

  it('reuses a result only while the file, rate and start stay the same', async () => {
    await create('same.mkv', 'testsrc2=s=64x64:r=30:d=1');
    const source = file('same.mkv');
    const first = await probeVideoTiming(source, 30, 0, FFPROBE);
    expect(first.frameCount).toBe(30);
    expect(await probeVideoTiming(source, 30, 0, FFPROBE)).toBe(first);
    expect((await probeVideoTiming(source, 60, 0, FFPROBE)).frameCount).toBe(59);
    const again = await probeVideoTiming(source, 30, 0, FFPROBE);
    expect(await probeVideoTiming(source, 30, 0.01, FFPROBE)).not.toBe(again);
    const latest = await probeVideoTiming(source, 30, 0, FFPROBE);
    // The same size and content, but written again.
    await writeFile(source, await readFile(source));
    expect(await probeVideoTiming(source, 30, 0, FFPROBE)).not.toBe(latest);
    await create('same.mkv', 'testsrc2=s=64x64:r=30:d=2');
    expect((await probeVideoTiming(source, 30, 0, FFPROBE)).frameCount).toBe(60);
  });
});
