import { describe, expect, it, vi } from 'vitest';
import { parseDryRunArguments, runDryRunCli, UsageError } from '../../src/cli/dry-run.js';
import { buildReport } from '../../src/report/report.js';

const base = [
  'input file.mp4',
  '--dry-run',
  '--motion-threshold',
  '0.02',
  '--audio-threshold',
  '4%',
];

describe('dry-run arguments', () => {
  it('parses explicit thresholds and safe defaults', () => {
    expect(parseDryRunArguments(base)).toMatchObject({
      file: 'input file.mp4',
      mode: 'auto',
      motionThreshold: 1311,
      audioThreshold: 2621,
      width: 400,
      blur: 9,
      noCache: false,
    });
  });

  it('parses fractions, durations, tracks, executables and cache bypass', () => {
    const result = parseDryRunArguments([
      ...base,
      '--mode',
      'motion',
      '--region',
      '0.5,0,0.5,1',
      '--margin-before=-0.2s',
      '--margin-after',
      '6f',
      '--min-cut',
      '200ms',
      '--audio-stream',
      '1',
      '--no-cache',
      '--ffmpeg',
      '/some path/ffmpeg',
      '--report',
      'json',
    ]);
    expect(result.region).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(result.marginBefore).toEqual({ kind: 'seconds', milliseconds: -200 });
    expect(result.marginAfter).toEqual({ kind: 'frames', frames: 6 });
    expect(result.noCache).toBe(true);
    expect(result.audioStream).toBe(1);
  });

  it.each(
    [
      ['--unknown'],
      ['--mode', 'invalid'],
      ['--audio-stream', '-1'],
      ['--audio-stream', '1.5'],
      ['--width', '0'],
      ['--blur', 'NaN'],
      ['--report', 'csv'],
      ['--region', '0,0,0,1'],
      ['--region', '0,0,,1'],
      ['--min-cut=-1s'],
      ['--min-clip', '0.5f'],
      ['--mode', 'auto', '--mode', 'motion'],
    ].map((extra) => ({ extra })),
  )('rejects invalid options $extra', ({ extra }) => {
    expect(() => parseDryRunArguments([...base, ...extra])).toThrow(UsageError);
  });

  it('parses optional audio cutoffs and rejects malformed/reversed bands', () => {
    expect(
      parseDryRunArguments([...base, '--audio-highpass', '300', '--audio-lowpass', '3000']),
    ).toMatchObject({ audioHighpassHz: 300, audioLowpassHz: 3000 });
    for (const extra of [
      ['--audio-highpass', '0'],
      ['--audio-highpass', 'NaN'],
      ['--audio-lowpass', ' '],
      ['--audio-highpass', '4000', '--audio-lowpass', '3000'],
    ]) {
      expect(() => parseDryRunArguments([...base, ...extra])).toThrow(UsageError);
    }
  });

  it('requires thresholds, one file and dry-run', () => {
    for (const args of [
      ['file.mp4', '--dry-run'],
      [...base, 'another.mp4'],
      base.filter((v) => v !== '--dry-run'),
    ]) {
      expect(() => parseDryRunArguments(args)).toThrow(UsageError);
    }
  });
});

describe('dry-run command output and status', () => {
  it('keeps stdout as JSON and mode/warnings on stderr', async () => {
    const report = buildReport({
      tool: { name: 'hw-video-auto-cut', version: '0.0.0' },
      path: 'input file.mp4',
      totalFrames: 3,
      timebase: { num: 30, den: 1 },
      mode: { requested: 'auto', used: 'motion' },
      settings: {},
      kept: [],
    });
    const analyze = vi.fn(() => Promise.resolve(report));
    const stdout = vi.fn();
    const stderr = vi.fn();
    expect(await runDryRunCli(base, '0.0.0', { stdout, stderr }, analyze)).toBe(0);
    expect(stdout).toHaveBeenCalledWith(`${JSON.stringify(report, null, 2)}\n`);
    expect(stderr).toHaveBeenCalledWith('Mode: auto -> motion\n');
    expect(stderr.mock.calls.some(([text]) => String(text).includes('all-removed'))).toBe(true);
  });

  it('does not analyze malformed arguments, exits 2 and emits no JSON', async () => {
    const analyze = vi.fn();
    const stdout = vi.fn();
    const stderr = vi.fn();
    expect(
      await runDryRunCli(['file.mp4', '--dry-run'], '0.0.0', { stdout, stderr }, analyze),
    ).toBe(2);
    expect(analyze).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
  });

  it('reports execution errors on stderr, exits 1 and emits no JSON', async () => {
    const stdout = vi.fn();
    const stderr = vi.fn();
    expect(
      await runDryRunCli(base, '0.0.0', { stdout, stderr }, () =>
        Promise.reject(new Error('decoder failed')),
      ),
    ).toBe(1);
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalledWith('decoder failed\n');
  });
});
