import { describe, expect, it, vi } from 'vitest';
import {
  describeAudioTracks,
  formatAudioTracks,
  inspectFastForwardAudio,
} from '../../src/cli/audio-tracks.js';

const track = (index: number, title?: string) => ({
  index,
  sampleRate: 48000,
  channels: 2,
  startTime: 0,
  ...(title === undefined ? {} : { title }),
});
const level = (index: number, peak: number, activeRatio: number) => ({ index, peak, activeRatio });

describe('audio track warning', () => {
  it('lists names, levels, activity and identical tracks, and marks the used one', () => {
    expect(
      formatAudioTracks(
        [track(0, 'Mix'), track(1, 'Mic'), track(2), track(3)],
        [
          level(0, 65535, 0.748),
          level(1, 32768, 0.205),
          { ...level(2, 65535, 0.748), sameAs: 0 },
          level(3, 0, 0),
        ],
        1,
      ),
    ).toEqual([
      '[audio-tracks] 4 audio tracks found; only track 1 is used. Choose the track that holds only the voice with --audio-stream.',
      '    0 "Mix": peak 0.0 dB, above the audio threshold 74.8% of the time',
      '  * 1 "Mic": peak -6.0 dB, above the audio threshold 20.5% of the time',
      '    2: peak 0.0 dB, above the audio threshold 74.8% of the time, same sound as track 0',
      '    3: silent',
    ]);
  });

  it('points out a quiet selected track and entirely quiet sources', () => {
    const audios = [track(0), track(1)];
    expect(formatAudioTracks(audios, [level(0, 5, 0), level(1, 9000, 0.5)], undefined)).toContain(
      '[audio-track-quiet] Track 0 never reaches the audio threshold, but another track does.',
    );
    const quiet = formatAudioTracks(audios, [level(0, 5, 0), level(1, 0, 0)], 1);
    expect(quiet[0]).toBe('[audio-tracks] 2 audio tracks found; only track 1 is used.');
    expect(quiet).toContain('[audio-tracks-quiet] No audio track reaches the audio threshold.');
  });

  it('keeps control characters and long names in a file from affecting the terminal', () => {
    const lines = formatAudioTracks(
      [track(0, 'a\u001b[31m\nb\u202e'), track(1, 'あ'.repeat(50))],
      undefined,
      undefined,
    );
    expect(lines.slice(1)).toEqual(['  * 0 "a [31m b"', `    1 "${'あ'.repeat(40)}..."`]);
  });

  it('is silent for one track, and only lists names when measuring fails', async () => {
    const request = { file: 'a.mkv', audioThreshold: 1311, ffmpeg: 'f', ffprobe: 'p' };
    const media = { videos: [], durationSeconds: 1 };
    const measure = vi.fn(() => Promise.reject(new Error('decode')));
    const describeWith = (count: number) =>
      describeAudioTracks(request, {
        probe: () => Promise.resolve({ ...media, audios: [track(0), track(1)].slice(0, count) }),
        measure,
      });
    expect(await describeWith(1)).toEqual([]);
    expect(measure).not.toHaveBeenCalled();
    expect((await describeWith(2)).slice(1)).toEqual(['  * 0', '    1']);
    expect(
      await describeAudioTracks(request, { probe: () => Promise.reject(new Error('x')) }),
    ).toEqual([]);
  });

  it('stops when interrupted while measuring', async () => {
    const controller = new AbortController();
    await expect(
      describeAudioTracks(
        { file: 'a.mkv', audioThreshold: 1311, ffmpeg: 'f', ffprobe: 'p' },
        {
          signal: controller.signal,
          probe: () =>
            Promise.resolve({ videos: [], durationSeconds: 1, audios: [track(0), track(1)] }),
          measure: () => {
            controller.abort();
            return Promise.reject(new Error('aborted'));
          },
        },
      ),
    ).rejects.toThrow();
  });

  it('stops when interrupted while probing, whatever the probe returns', async () => {
    const request = { file: 'a.mkv', audioThreshold: 1311, ffmpeg: 'f', ffprobe: 'p' };
    for (const outcome of [
      () => Promise.reject(new Error('x')),
      () => Promise.resolve({ videos: [], durationSeconds: 1, audios: [track(0)] }),
    ]) {
      const controller = new AbortController();
      const probe = () => {
        controller.abort();
        return outcome();
      };
      await expect(
        describeAudioTracks(request, { signal: controller.signal, probe }),
      ).rejects.toThrow();
    }
  });
});

describe('audio before a fast-forward', () => {
  const inspect = (peaks: number[] | Error, muteRemoved = false, count = 2) =>
    inspectFastForwardAudio(
      { file: 'a.mkv', audioThreshold: 2621, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', muteRemoved },
      {
        probe: () =>
          Promise.resolve({
            durationSeconds: 1,
            videos: [],
            audios: Array.from({ length: count }, (_, i) => track(i)),
          }),
        measure: () => Promise.resolve([level(0, 0, 0), level(1, 5, 0)]),
        measurePeaks: () =>
          peaks instanceof Error ? Promise.reject(peaks) : Promise.resolve(peaks),
      },
    );

  it('leaves silent tracks out and says so', async () => {
    expect(await inspect([], false, 0)).toEqual({ lines: [], silent: true });
    expect(await inspect([-Infinity, -120])).toEqual({
      lines: [expect.stringContaining('All audio tracks (2)')],
      silent: true,
    });
  });

  it('keeps any sound, lists the tracks and tells what happens to it', async () => {
    const sped = await inspect([-Infinity, -90.308999]);
    expect(sped.silent).toBe(false);
    expect(sped.lines[0]).toContain('[audio-tracks]');
    expect(sped.lines.at(-1)).toContain('sped up');
    expect((await inspect([-Infinity, -3], true)).lines.at(-1)).toContain('muted');
  });

  it('decodes a source with a clear sound only once', async () => {
    const probe = vi.fn(() =>
      Promise.resolve({ videos: [], durationSeconds: 1, audios: [track(0), track(1)] }),
    );
    const measurePeaks = vi.fn(() => Promise.resolve([-Infinity, -120]));
    const run = (peak: number) =>
      inspectFastForwardAudio(
        { file: 'a.mkv', audioThreshold: 2621, ffmpeg: 'f', ffprobe: 'p' },
        {
          probe,
          measure: () => Promise.resolve([level(0, 0, 0), level(1, peak, 0)]),
          measurePeaks,
        },
      );
    expect((await run(9000)).silent).toBe(false);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(measurePeaks).not.toHaveBeenCalled();
    // A trace that mixing or resampling could have added does not count as sound by itself.
    expect((await run(5)).silent).toBe(true);
    expect(measurePeaks).toHaveBeenCalledTimes(1);
  });

  it('leaves a probing problem to the analysis', async () => {
    expect(
      await inspectFastForwardAudio(
        { file: 'a.mkv', audioThreshold: 2621, ffmpeg: 'f', ffprobe: 'p' },
        { probe: () => Promise.reject(new Error('broken')) },
      ),
    ).toEqual({ lines: [], silent: false });
  });

  it('says only what happens to the sound of a single track', async () => {
    expect((await inspect([-3], false, 1)).lines).toEqual([
      expect.stringContaining('[removed-audio]'),
    ]);
  });

  it('keeps the sound when it cannot be measured', async () => {
    expect((await inspect(new Error('decode failed'))).silent).toBe(false);
  });
});
