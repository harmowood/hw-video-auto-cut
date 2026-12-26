import { videoEncodingArgs } from '../../src/render/render.js';
import { describe, expect, it } from 'vitest';
import { buildRenderGraph } from '../../src/render/graph.js';

const tb = { num: 30, den: 1 };
const intervals = [
  { start: 0, end: 30 },
  { start: 90, end: 120 },
];

describe('render graph', () => {
  it('trims video on the source timeline and concatenates without audio', () => {
    const result = buildRenderGraph(intervals, tb, { totalFrames: 120 });
    expect(result.outputFrames).toBe(60);
    expect(result.graph).toContain('trim=start_frame=90:end_frame=120,setpts=PTS-STARTPTS');
    expect(result.graph).toContain('concat=n=2:v=1:a=0,settb=1/30,setpts=N[vout]');
    expect(result.graph).not.toContain('aout');
  });

  it('aligns the selected audio, pads short audio and fades only cut boundaries', () => {
    const { graph } = buildRenderGraph(intervals, tb, {
      totalFrames: 120,
      audio: { index: 1, offsetSeconds: 0.5, sampleRate: 48000 },
    });
    expect(graph).toContain('[0:a:1]');
    expect(graph).toContain('adelay=24000S:all=1');
    expect(graph).toContain('apad,asplit=2');
    expect(graph).toContain('[v0][v1]concat=n=2:v=1:a=0,settb=1/30,setpts=N[vout]');
    expect(graph).toContain('[a0][a1]concat=n=2:v=0:a=1[aout]');
    expect(graph.match(/afade=t=in/g)).toHaveLength(1);
    expect(graph.match(/afade=t=out/g)).toHaveLength(1);
  });

  it('keeps the rounding of audio segments from adding up over many cuts', () => {
    const ntsc = { num: 30000, den: 1001 };
    const many = Array.from({ length: 1000 }, (_, i) => ({ start: i * 15, end: i * 15 + 8 }));
    const { graph } = buildRenderGraph(many, ntsc, {
      totalFrames: 15000,
      audio: { index: 0, offsetSeconds: 0, sampleRate: 8000 },
    });
    const samples = [...graph.matchAll(/atrim=end_sample=(\d+)/g)].map((match) => Number(match[1]));
    expect(samples).toHaveLength(1000);
    expect(new Set(samples)).toEqual(new Set([2135, 2136]));
    expect(samples.reduce((sum, value) => sum + value, 0)).toBe(
      Math.round((8000 * 1001 * 8000) / 30000),
    );
  });

  it('speeds up the sound of fast-forwarded parts to their exact output length, or mutes it', () => {
    const options = {
      totalFrames: 130,
      audio: { index: 0, offsetSeconds: 0, sampleRate: 48000 },
      removedSpeed: 8,
    };
    const { graph, outputFrames } = buildRenderGraph(intervals, tb, options);
    // 60 frames at 8x are 8 frames (tempo 7.5), the last 10 are 2 frames (tempo 5).
    expect(outputFrames).toBe(70);
    expect(graph).toContain("trim=start_frame=30:end_frame=90,select='not(mod(n,8))'");
    expect(graph).toContain(
      'atrim=end=2,atempo=2,atempo=2,atempo=1.875000000,apad,atrim=end_sample=12800,afade=t=in',
    );
    expect(graph).toContain('atempo=2,atempo=2,atempo=1.250000000,apad,atrim=end_sample=3200,');
    expect(graph).toContain('[a0][a1][a2][a3]concat=n=4:v=0:a=1[aout]');
    const muted = buildRenderGraph(intervals, tb, { ...options, muteRemoved: true }).graph;
    expect(muted).not.toContain('atempo');
    expect(muted).toContain('atrim=end_sample=12800,volume=0[a1]');
    expect(muted.match(/volume=0/g)).toHaveLength(2);
    expect(() => buildRenderGraph(intervals, tb, { totalFrames: 130, muteRemoved: true })).toThrow(
      /fast-forward speed/,
    );
  });

  it('handles the slowest and fastest speeds, single frames and an entirely removed source', () => {
    const audio = { index: 0, offsetSeconds: 0, sampleRate: 48000 };
    const build = (removedSpeed: number, end = 100, muteRemoved = false) =>
      buildRenderGraph([{ start: 0, end }], tb, {
        totalFrames: 228,
        audio,
        removedSpeed,
        muteRemoved,
      });
    expect(build(2)).toMatchObject({ outputFrames: 164 });
    expect(build(2).graph).toContain('atrim=end=4.266666667,atempo=2.000000000,apad');
    expect(build(64)).toMatchObject({ outputFrames: 102 });
    expect(build(64).graph.match(/atempo=/g)).toHaveLength(6);
    for (const speed of [1, 65, 2.5]) expect(() => build(speed)).toThrow();
    // One removed frame keeps its length, so only muting changes its sound.
    expect(build(8, 227).graph).not.toContain('atempo');
    expect(build(8, 227, true).graph.match(/volume=0/g)).toHaveLength(1);
    const all = buildRenderGraph([], tb, { totalFrames: 120, audio, removedSpeed: 8 });
    expect(all.outputFrames).toBe(15);
    expect(all.graph).toContain('atrim=end_sample=24000');
    expect(all.graph).not.toContain('afade');
  });

  it('trims audio that starts earlier than video', () => {
    expect(
      buildRenderGraph(intervals, tb, {
        totalFrames: 120,
        audio: { index: 0, offsetSeconds: -0.5, sampleRate: 48000 },
      }).graph,
    ).toContain('atrim=start_sample=24000');
  });

  it('rejects empty, overlapping, out-of-range and fractional intervals', () => {
    for (const kept of [
      [],
      [{ start: -1, end: 1 }],
      [{ start: 1, end: 1 }],
      [{ start: 0, end: 121 }],
      [{ start: 0.5, end: 1 }],
      [
        { start: 20, end: 40 },
        { start: 30, end: 50 },
      ],
    ]) {
      expect(() => buildRenderGraph(kept, tb, { totalFrames: 120 })).toThrow();
    }
  });

  it('rejects invalid timebases, source lengths and audio parameters', () => {
    expect(() => buildRenderGraph(intervals, { num: 0, den: 1 }, { totalFrames: 120 })).toThrow();
    expect(() => buildRenderGraph(intervals, tb, { totalFrames: NaN })).toThrow();
    expect(() =>
      buildRenderGraph(intervals, tb, {
        totalFrames: 120,
        audio: { index: -1, offsetSeconds: 0, sampleRate: 48000 },
      }),
    ).toThrow();
  });
});

it.each(['h264_nvenc', 'h264_videotoolbox', 'h264_qsv', 'h264_amf'] as const)(
  'selects hardware-specific bitrate arguments for %s',
  (encoder) => {
    expect(videoEncodingArgs({ encoder, bitrateKbps: 6000 })).toEqual([
      '-c:v',
      encoder,
      '-b:v',
      '6000k',
      '-pix_fmt',
      'nv12',
    ]);
  },
);
