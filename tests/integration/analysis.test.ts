import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { motionLevels } from '../../src/adapters/ffmpeg-video.js';
import { probeMedia } from '../../src/adapters/ffprobe.js';
import { maskToIntervals } from '../../src/core/intervals.js';
import { applyMargin } from '../../src/core/margin.js';
import { levelsToMask } from '../../src/core/mask.js';
import { smooth } from '../../src/core/smoothing.js';
import { chromaShift, regionToCrop } from '../../src/core/region.js';
import { makeSaneTimebase, rationalToFloat } from '../../src/core/timebase.js';
import { durationToFrames, parseDuration, parseThreshold } from '../../src/core/units.js';
import { FFMPEG, FFPROBE } from '../helpers/exec.js';
import { generateFixtures, type Fixture } from '../helpers/fixtures.js';

/**
 * These tests check the analysis against what the generated media is built to contain, so they do
 * not depend on the exact FFmpeg version. Exact comparison with Auto-Editor is in
 * reference.test.ts (opt-in).
 */
describe('analysis of generated media', () => {
  let directory = '';
  let fixtures: Fixture[] = [];
  const file = (name: string): string => {
    const found = fixtures.find((f) => f.file.endsWith(name));
    if (found === undefined) throw new Error(`missing fixture ${name}`);
    return found.file;
  };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac 解析 '));
    fixtures = await generateFixtures(directory);
  }, 120_000);

  afterAll(async () => {
    if (directory !== '') await rm(directory, { recursive: true, force: true });
  });

  const defaults = (levels: number[], threshold: string, fps: number): boolean[] => {
    const frames = (text: string): number => durationToFrames(parseDuration(text), fps);
    return smooth(
      applyMargin(levelsToMask(levels, parseThreshold(threshold)), frames('0.2s'), frames('0.2s')),
      frames('0.2s'),
      frames('0.1s'),
    );
  };

  it('finds the moving part of a video without audio', async () => {
    const info = await probeMedia(file('no-audio.mp4'), FFPROBE);
    expect(info.videos).toHaveLength(1);
    expect(info.audios).toHaveLength(0);
    const fps = rationalToFloat(makeSaneTimebase(info.videos[0]?.avgFrameRate));
    expect(fps).toBe(30);

    const levels = await motionLevels(file('no-audio.mp4'), {
      ffmpeg: FFMPEG,
      fps,
      startSeconds: info.videos[0]?.startTime ?? 0,
    });
    expect(levels).toHaveLength(120);
    expect(levels[0]).toBe(0);
    expect(levels.slice(5, 55).every((v) => v >= parseThreshold('0.02'))).toBe(true);
    expect(levels.slice(70).every((v) => v === 0)).toBe(true);

    // Moving frames 1..60, plus 6 frames of margin after them.
    expect(maskToIntervals(defaults(levels, '0.02', fps))).toEqual([{ start: 0, end: 67 }]);
  });

  it('finds tone bursts in audio, independent of the picture', async () => {
    const info = await probeMedia(file('tone-bursts.mp4'), FFPROBE);
    const audio = info.audios[0];
    if (audio === undefined) throw new Error('no audio stream');
    expect(audio.sampleRate).toBe(48000);

    const levels = await audioLevels(file('tone-bursts.mp4'), {
      ffmpeg: FFMPEG,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      fps: 30,
    });
    // AAC decoders differ slightly in how many padding samples they emit.
    expect(levels.length).toBeGreaterThanOrEqual(120);
    expect(levels.length).toBeLessThanOrEqual(122);
    const mask = defaults(levels, '0.04', 30);
    // Tone for 0-1 s and 3-4 s, silence for 1-3 s.
    expect(mask.slice(2, 28).every(Boolean)).toBe(true);
    expect(mask.slice(45, 75).some(Boolean)).toBe(false);
    expect(mask.slice(95, 118).every(Boolean)).toBe(true);
  });

  it('reports an all-silent audio track as silent', async () => {
    const audio = (await probeMedia(file('silent-audio.mp4'), FFPROBE)).audios[0];
    if (audio === undefined) throw new Error('no audio stream');
    const levels = await audioLevels(file('silent-audio.mp4'), {
      ffmpeg: FFMPEG,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      fps: 30,
    });
    expect(levels.length).toBeGreaterThan(100);
    expect(levels.every((v) => v === 0)).toBe(true);
  });

  it('keeps one level per timebase frame for 29.97 fps video', async () => {
    const info = await probeMedia(file('ntsc-2997.mp4'), FFPROBE);
    const tb = makeSaneTimebase(info.videos[0]?.avgFrameRate);
    expect(tb).toEqual({ num: 30000, den: 1001 });
    const levels = await motionLevels(file('ntsc-2997.mp4'), {
      ffmpeg: FFMPEG,
      fps: rationalToFloat(tb),
      startSeconds: info.videos[0]?.startTime ?? 0,
    });
    expect(levels).toHaveLength(120);
  });

  it('fills the gaps of variable-frame-rate video', async () => {
    const info = await probeMedia(file('vfr.mp4'), FFPROBE);
    const fps = rationalToFloat(makeSaneTimebase(info.videos[0]?.avgFrameRate));
    const levels = await motionLevels(file('vfr.mp4'), {
      ffmpeg: FFMPEG,
      fps,
      startSeconds: info.videos[0]?.startTime ?? 0,
    });
    // About 4 s of video at the (rounded) average frame rate.
    expect(levels.length).toBeGreaterThan(Math.floor(3.9 * fps));
    expect(levels.length).toBeLessThan(Math.ceil(4.1 * fps));
  });

  it('analyzes only the requested region', async () => {
    const info = await probeMedia(file('half-moving.mp4'), FFPROBE);
    const stream = info.videos[0];
    if (stream === undefined) throw new Error('no video stream');
    expect(stream.pixFmt).toBe('yuv420p');
    const analyze = (x: number, w: number): Promise<number[]> =>
      motionLevels(file('half-moving.mp4'), {
        ffmpeg: FFMPEG,
        fps: 30,
        startSeconds: stream.startTime,
        crop: regionToCrop(stream, { x, y: 0, w, h: 1 }, chromaShift(stream.pixFmt)),
      });

    const whole = await analyze(0, 1);
    const left = await analyze(0, 0.5);
    const right = await analyze(0.5, 0.5);
    const threshold = parseThreshold('0.02');
    expect(whole).toHaveLength(120);
    // The moving pattern is in the right half only (frames 1-59; a scene change at 60).
    expect(left.every((v) => v === 0)).toBe(true);
    expect(right.slice(5, 55).every((v) => v >= threshold)).toBe(true);
    expect(right.slice(70).every((v) => v === 0)).toBe(true);
    // The same change is a bigger part of the right half than of the whole picture.
    expect(right[10] ?? 0).toBeGreaterThan(whole[10] ?? 0);
  });

  it('analyzes a very short clip', async () => {
    const info = await probeMedia(file('tiny.mp4'), FFPROBE);
    const levels = await motionLevels(file('tiny.mp4'), {
      ffmpeg: FFMPEG,
      fps: 30,
      startSeconds: info.videos[0]?.startTime ?? 0,
    });
    expect(levels).toHaveLength(6);
  });
});
