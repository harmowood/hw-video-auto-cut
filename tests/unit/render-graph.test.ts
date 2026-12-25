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
    expect(result.keptFrames).toBe(60);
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
