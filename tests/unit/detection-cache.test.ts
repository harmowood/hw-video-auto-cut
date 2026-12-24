import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectMedia } from '../../src/detection/media.js';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { motionLevels } from '../../src/adapters/ffmpeg-video.js';
import { probeMedia, probeVideoFrameCount } from '../../src/adapters/ffprobe.js';
import { runCapture } from '../../src/adapters/process.js';

vi.mock('../../src/adapters/ffmpeg-audio.js', () => ({ audioLevels: vi.fn() }));
vi.mock('../../src/adapters/ffmpeg-video.js', () => ({ motionLevels: vi.fn() }));
vi.mock('../../src/adapters/ffprobe.js', () => ({
  probeMedia: vi.fn(),
  probeVideoFrameCount: vi.fn(),
}));
vi.mock('../../src/adapters/process.js', () => ({ runCapture: vi.fn() }));

let directory = '';
let file = '';
let cache = { directory: '' };
const base = { mode: 'combined', audioThreshold: 10, motionThreshold: 10 } as const;
const media = () => ({
  videos: [
    {
      index: 0,
      avgFrameRate: { num: 30, den: 1 },
      startTime: 0,
      width: 320,
      height: 180,
      pixFmt: 'yuv420p',
    },
  ],
  audios: [0, 1].map((index) => ({ index, sampleRate: 48000, channels: 1, startTime: 0 })),
  durationSeconds: 1,
});

beforeEach(async () => {
  vi.resetAllMocks();
  directory = await mkdtemp(join(tmpdir(), 'hwvac cached detection '));
  file = join(directory, 'video.mp4');
  cache = { directory: join(directory, 'cache') };
  await writeFile(file, 'input');
  vi.mocked(probeMedia).mockResolvedValue(media());
  vi.mocked(probeVideoFrameCount).mockResolvedValue(3);
  vi.mocked(runCapture).mockResolvedValue('ffmpeg test build 1');
  vi.mocked(motionLevels).mockResolvedValue([0, 20, 0]);
  vi.mocked(audioLevels).mockResolvedValue([20, 0, 0]);
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('detection cache wiring', () => {
  it('reuses decoded levels when decision settings change', async () => {
    const first = await detectMedia(file, { ...base, cache });
    const second = await detectMedia(file, {
      ...base,
      cache,
      motionThreshold: 30,
      audioThreshold: 30,
      marginBefore: 2,
      marginAfter: 2,
      minClip: 1,
    });
    expect(first.kept).toEqual([{ start: 0, end: 2 }]);
    expect(second.kept).toEqual([]);
    expect(motionLevels).toHaveBeenCalledTimes(1);
    expect(audioLevels).toHaveBeenCalledTimes(1);
    expect(await readdir(cache.directory)).toHaveLength(2);
  });

  it.each([{ width: 200 }, { blur: 0 }, { region: { x: 0.5, y: 0, w: 0.5, h: 1 } }])(
    'invalidates motion-only parameters %j',
    async (changed) => {
      await detectMedia(file, { ...base, cache });
      await detectMedia(file, { ...base, cache, ...changed });
      expect(motionLevels).toHaveBeenCalledTimes(2);
      expect(audioLevels).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    'invalidates audio but reuses motion when analysis cutoffs change (parallel: %s)',
    async (parallelAnalysis) => {
      const options = { ...base, cache, parallelAnalysis };
      await detectMedia(file, { ...options });
      await detectMedia(file, { ...options, audioHighpassHz: 300 });
      await detectMedia(file, { ...options, audioHighpassHz: 300, audioLowpassHz: 3000 });
      await detectMedia(file, {
        ...options,
        audioHighpassHz: 300,
        audioLowpassHz: 3000,
        audioThreshold: 25,
      });
      expect(motionLevels).toHaveBeenCalledTimes(1);
      expect(audioLevels).toHaveBeenCalledTimes(3);
      expect(audioLevels).toHaveBeenLastCalledWith(
        file,
        expect.objectContaining({ highpassHz: 300, lowpassHz: 3000 }),
      );
    },
  );

  it('starts audio before motion completes when parallel analysis is requested', async () => {
    let finishMotion: (levels: number[]) => void = () => {
      throw new Error('Motion has not started');
    };
    const motionFinished = new Promise<number[]>((resolve) => {
      finishMotion = resolve;
    });
    vi.mocked(motionLevels).mockReturnValueOnce(motionFinished);
    vi.mocked(audioLevels).mockImplementationOnce(() => {
      finishMotion([0, 10, 0]);
      return Promise.resolve([0, 10, 0]);
    });
    const parallel = await detectMedia(file, {
      ...base,
      cache: { enabled: false },
      parallelAnalysis: true,
    });
    vi.mocked(motionLevels).mockResolvedValueOnce([0, 10, 0]);
    vi.mocked(audioLevels).mockResolvedValueOnce([0, 10, 0]);
    const serial = await detectMedia(file, { ...base, cache: { enabled: false } });
    expect(parallel).toEqual(serial);
  });

  it('waits for audio to finish before reporting a motion failure', async () => {
    const error = new Error('motion decoder failed');
    let releaseAudio!: (levels: number[]) => void;
    const pending = new Promise<number[]>((resolve) => {
      releaseAudio = resolve;
    });
    vi.mocked(audioLevels).mockReturnValueOnce(pending);
    vi.mocked(motionLevels).mockRejectedValueOnce(error);
    const rejected = vi.fn();
    const result = detectMedia(file, {
      ...base,
      cache: { enabled: false },
      parallelAnalysis: true,
    }).catch(rejected);
    await vi.waitFor(() => {
      expect(audioLevels).toHaveBeenCalledOnce();
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(rejected).not.toHaveBeenCalled();
    releaseAudio([]);
    await result;
    expect(rejected).toHaveBeenCalledWith(error);
  });

  it('keys selected audio tracks and alignment offsets separately', async () => {
    await detectMedia(file, { ...base, cache });
    await detectMedia(file, { ...base, cache, audioStream: 1 });
    const changed = media();
    changed.audios = changed.audios.map((stream) => ({ ...stream, startTime: 0.5 }));
    vi.mocked(probeMedia).mockResolvedValue(changed);
    await detectMedia(file, { ...base, cache });
    expect(motionLevels).toHaveBeenCalledTimes(1);
    expect(audioLevels).toHaveBeenCalledTimes(3);
  });

  it('invalidates both kinds after timebase, input or decoder changes', async () => {
    await detectMedia(file, { ...base, cache });
    const changed = media();
    changed.videos = changed.videos.map((stream) => ({
      ...stream,
      avgFrameRate: { num: 60, den: 1 },
    }));
    vi.mocked(probeMedia).mockResolvedValue(changed);
    await detectMedia(file, { ...base, cache });
    await utimes(file, new Date(10000), new Date(10000));
    await detectMedia(file, { ...base, cache });
    vi.mocked(runCapture).mockResolvedValue('ffmpeg test build 2');
    await detectMedia(file, { ...base, cache });
    expect(motionLevels).toHaveBeenCalledTimes(4);
    expect(audioLevels).toHaveBeenCalledTimes(4);
  });

  it('bypasses cache reads and writes when disabled', async () => {
    await detectMedia(file, { ...base, cache });
    await detectMedia(file, { ...base, cache: { ...cache, enabled: false } });
    expect(motionLevels).toHaveBeenCalledTimes(2);
    expect(audioLevels).toHaveBeenCalledTimes(2);
    expect(runCapture).toHaveBeenCalledTimes(1);
    expect(await readdir(cache.directory)).toHaveLength(2);
  });

  it('does not run motion analysis in audio mode even on repeated calls', async () => {
    await detectMedia(file, { ...base, mode: 'audio', cache });
    await detectMedia(file, { ...base, mode: 'audio', cache });
    expect(audioLevels).toHaveBeenCalledTimes(1);
    expect(motionLevels).not.toHaveBeenCalled();
    expect(probeVideoFrameCount).toHaveBeenCalledTimes(2);
  });

  it('uses analysis results when the cache directory is unusable', async () => {
    const result = await detectMedia(file, { ...base, cache: { directory: file } });
    expect(result.kept).toEqual([{ start: 0, end: 2 }]);
  });
});
