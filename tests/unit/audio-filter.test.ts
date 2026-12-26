import { describe, expect, it } from 'vitest';
import { buildAudioCutGraph, frameSeconds } from '../../src/adapters/ffmpeg-audio-filter.js';

const tb30 = { num: 30, den: 1 };

describe('frameSeconds', () => {
  it('prints exact seconds without an exponent or trailing zeros', () => {
    expect(frameSeconds(0, tb30)).toBe('0');
    expect(frameSeconds(15, tb30)).toBe('0.5');
    expect(frameSeconds(30, tb30)).toBe('1');
    expect(frameSeconds(1, tb30)).toBe('0.033333333');
  });
  it('uses the exact rational timebase for 29.97 fps', () => {
    expect(frameSeconds(30000, { num: 30000, den: 1001 })).toBe('1001');
    expect(frameSeconds(1, { num: 30000, den: 1001 })).toBe('0.033366667');
  });
});

describe('buildAudioCutGraph', () => {
  it('returns undefined when nothing is kept', () => {
    expect(buildAudioCutGraph([], tb30)).toBeUndefined();
  });

  it('trims each interval, fades both cut edges, and concatenates', () => {
    const result = buildAudioCutGraph(
      [
        { start: 30, end: 60 },
        { start: 90, end: 120 },
      ],
      tb30,
      { totalFrames: 300 },
    );
    expect(result?.output).toBe('[aout]');
    expect(result?.keptFrames).toBe(60);
    expect(result?.graph).toBe(
      '[0:a:0]atrim=start=1:end=2,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.010000,afade=t=out:st=0.990000:d=0.010000[ac0];' +
        '[0:a:0]atrim=start=3:end=4,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.010000,afade=t=out:st=0.990000:d=0.010000[ac1];' +
        '[ac0][ac1]concat=n=2:v=0:a=1[aout]',
    );
  });

  it('leaves out the fade where the interval touches the start or the end of the source', () => {
    const graph =
      buildAudioCutGraph([{ start: 0, end: 30 }], tb30, { totalFrames: 30 })?.graph ?? '';
    expect(graph).toBe('[0:a:0]atrim=start=0:end=1,asetpts=PTS-STARTPTS[aout]');
    const tail = buildAudioCutGraph([{ start: 30, end: 60 }], tb30, { totalFrames: 60 })?.graph;
    expect(tail).toContain('afade=t=in');
    expect(tail).not.toContain('afade=t=out');
  });

  it('keeps a single interval as one chain with the requested output label', () => {
    const result = buildAudioCutGraph([{ start: 30, end: 60 }], tb30, { output: '[x]' });
    expect(result?.graph.endsWith('[x]')).toBe(true);
    expect(result?.graph).not.toContain('concat');
  });

  it('limits the fade to half of a short segment', () => {
    // 2 frames at 30 fps = 66.7 ms; a 100 ms fade becomes 33.3 ms.
    const graph = buildAudioCutGraph([{ start: 30, end: 32 }], tb30, { fadeSeconds: 0.1 })?.graph;
    expect(graph).toContain('afade=t=in:st=0:d=0.033333');
    expect(graph).toContain('afade=t=out:st=0.033333:d=0.033333');
  });

  it('adds no fades when the length is 0', () => {
    const graph = buildAudioCutGraph([{ start: 30, end: 60 }], tb30, { fadeSeconds: 0 })?.graph;
    expect(graph).not.toContain('afade');
  });

  it('rejects a changed length that is impossible or lacks the sample rate', () => {
    const part = { start: 0, end: 10 };
    for (const outputFrames of [0, 11, 1.5])
      expect(() =>
        buildAudioCutGraph([{ ...part, outputFrames }], tb30, { sampleRate: 48000 }),
      ).toThrow(/output length/);
    expect(() => buildAudioCutGraph([{ ...part, outputFrames: 2 }], tb30)).toThrow(/sample rate/);
    expect(() => buildAudioCutGraph([{ ...part, muted: true }], tb30)).toThrow(/sample rate/);
  });

  it('rejects invalid fade lengths and intervals', () => {
    expect(() => buildAudioCutGraph([{ start: 0, end: 1 }], tb30, { fadeSeconds: -1 })).toThrow();
    expect(() =>
      buildAudioCutGraph([{ start: 0, end: 1 }], tb30, { fadeSeconds: Number.NaN }),
    ).toThrow();
    expect(() => buildAudioCutGraph([{ start: 5, end: 5 }], tb30)).toThrow(/Empty or reversed/);
  });
});
