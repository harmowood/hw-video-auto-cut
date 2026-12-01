import { describe, expect, it, vi } from 'vitest';
import { detect, type DetectionMode } from '../../src/detection/detect.js';

const options = { motionThreshold: 10, audioThreshold: 10 };
const sources = () => ({
  motion: vi.fn(() => Promise.resolve([0, 20, 0])),
  audio: vi.fn(() => Promise.resolve([20, 0, 0, 20])),
});

describe('detection modes', () => {
  it.each([
    ['motion', [false, true, false]],
    ['audio', [true, false, false, true]],
    ['combined', [true, true, false, true]],
    ['auto', [true, true, false, true]],
  ] as const)('%s selects and combines levels', async (mode, mask) => {
    const input = sources();
    const result = await detect(input, { ...options, mode });
    expect(result.mask).toEqual(mask);
    expect(result.requestedMode).toBe(mode);
    expect(result.effectiveMode).toBe(mode === 'auto' ? 'combined' : mode);
    expect(input.motion).toHaveBeenCalledTimes(mode === 'audio' ? 0 : 1);
    expect(input.audio).toHaveBeenCalledTimes(mode === 'motion' ? 0 : 1);
  });

  it.each(['auto', 'combined'] as const)('%s falls back when audio is absent', async (mode) => {
    const result = await detect({ motion: sources().motion }, { ...options, mode });
    expect(result.effectiveMode).toBe('motion');
    expect(result.audioState).toBe('missing');
    expect(result.warnings.map((w) => w.code)).toEqual(['audio-missing']);
  });

  it('refuses missing or silent audio in audio mode, even at threshold zero', async () => {
    await expect(
      detect({ motion: sources().motion }, { ...options, mode: 'audio' }),
    ).rejects.toThrow('requires');
    await expect(
      detect(
        { ...sources(), audio: () => Promise.resolve([0, 0]) },
        { ...options, audioThreshold: 0, mode: 'audio' },
      ),
    ).rejects.toThrow('entirely silent');
  });

  it('uses exact zero for silence; quiet audio still selects combined', async () => {
    const quiet = await detect(
      { ...sources(), audio: () => Promise.resolve([1, 0]) },
      { ...options, mode: 'auto' },
    );
    expect(quiet.effectiveMode).toBe('combined');
    expect(quiet.audioState).toBe('below-threshold');
    const silent = await detect(
      { ...sources(), audio: () => Promise.resolve([0, 0]) },
      { ...options, mode: 'auto' },
    );
    expect(silent.effectiveMode).toBe('motion');
    expect(silent.warnings[0]?.code).toBe('audio-silent');
  });

  it('silent audio cannot retain the entire clip at a zero threshold', async () => {
    const result = await detect(
      { ...sources(), audio: () => Promise.resolve([0, 0, 0]) },
      { ...options, mode: 'combined', audioThreshold: 0 },
    );
    expect(result.mask).toEqual([false, true, false]);
    expect(result.warnings).toEqual([]);
  });

  it('warns about continuous audio without claiming to detect BGM', async () => {
    const result = await detect(
      { ...sources(), audio: () => Promise.resolve([20, 20, 20]) },
      { ...options, mode: 'combined' },
    );
    expect(result.warnings[0]?.code).toBe('continuous-audio');
    expect(result.kept).toEqual([{ start: 0, end: 3 }]);
  });

  it('applies margins after OR and returns resolved settings and intervals', async () => {
    const result = await detect(sources(), { ...options, mode: 'combined', marginAfter: 1 });
    expect(result.mask).toEqual([true, true, true, true]);
    expect(result.kept).toEqual([{ start: 0, end: 4 }]);
    expect(result.settings).toEqual({
      ...options,
      mode: 'combined',
      marginBefore: 0,
      marginAfter: 1,
      minCut: 0,
      minClip: 0,
    });
  });

  it('smooths short kept runs and short cuts after thresholding', async () => {
    const result = await detect(
      { motion: () => Promise.resolve([20, 0, 0, 20, 20, 0, 20, 20]) },
      {
        ...options,
        mode: 'motion',
        minClip: 2,
        minCut: 2,
      },
    );
    expect(result.kept).toEqual([{ start: 3, end: 8 }]);
  });

  it('bounds both modalities before margin and smoothing', async () => {
    const result = await detect(
      {
        videoFrameCount: 3,
        motion: () => Promise.resolve([0, 0, 0]),
        audio: () => Promise.resolve([0, 0, 0, 20, 20]),
      },
      { ...options, mode: 'combined', marginBefore: 2, minClip: 2 },
    );
    expect(result.frameCount).toBe(3);
    expect(result.mask).toEqual([false, false, false]);
    expect(result.kept).toEqual([]);
  });

  it('ignores audio outside the video when choosing auto mode', async () => {
    const result = await detect(
      { ...sources(), videoFrameCount: 2, audio: () => Promise.resolve([0, 0, 20]) },
      { ...options, mode: 'auto' },
    );
    expect(result.effectiveMode).toBe('motion');
    expect(result.audioState).toBe('silent');
  });

  it('false-pads short audio to the full video extent', async () => {
    const result = await detect(
      { ...sources(), videoFrameCount: 5, audio: () => Promise.resolve([20]) },
      { ...options, mode: 'audio' },
    );
    expect(result.frameCount).toBe(5);
    expect(result.mask).toEqual([true, false, false, false, false]);
  });

  it.each([0, -1, 1.5, NaN])('rejects invalid video frame count %s', async (videoFrameCount) => {
    await expect(
      detect({ ...sources(), videoFrameCount }, { ...options, mode: 'auto' }),
    ).rejects.toThrow('frame count');
  });

  it('propagates decode errors instead of silently changing mode', async () => {
    await expect(
      detect(
        { ...sources(), audio: () => Promise.reject(new Error('decode failed')) },
        { ...options, mode: 'auto' },
      ),
    ).rejects.toThrow('decode failed');
  });

  it.each([[], [NaN], [-1], [65536], [0.5]].map((levels) => ({ levels })))(
    'rejects invalid levels %j',
    async ({ levels }) => {
      await expect(
        detect({ motion: () => Promise.resolve(levels) }, { ...options, mode: 'motion' }),
      ).rejects.toThrow();
    },
  );

  it('rejects invalid modes, thresholds and durations before decoding', async () => {
    for (const override of [
      { mode: 'bad' as DetectionMode },
      { audioThreshold: NaN },
      { minClip: -1 },
      { minCut: 0.5 },
    ]) {
      const input = sources();
      await expect(detect(input, { ...options, mode: 'auto', ...override })).rejects.toThrow();
      expect(input.motion).not.toHaveBeenCalled();
      expect(input.audio).not.toHaveBeenCalled();
    }
  });
});
