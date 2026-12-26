import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  it('accepts repeated keep/cut options but still rejects malformed ranges', () => {
    const result = parseDryRunArguments([
      ...base,
      '--keep',
      '1-2',
      '--keep',
      '3f-4f',
      '--cut',
      '0-1',
    ]);
    expect(result.keep).toHaveLength(2);
    expect(result.cut).toHaveLength(1);
    expect(() => parseDryRunArguments([...base, '--keep', 'broken'])).toThrow(UsageError);
  });

  it('accepts EDL/DF output options and rejects DF for JSON', () => {
    expect(parseDryRunArguments([...base, '--report', 'edl', '--drop-frame'])).toMatchObject({
      reportFormat: 'edl',
      dropFrame: true,
    });
    expect(() => parseDryRunArguments([...base, '--drop-frame'])).toThrow(UsageError);
  });

  it('parses the fast-forward speed and rejects bad values and EDL', () => {
    expect(parseDryRunArguments(base).removedSpeed).toBeUndefined();
    expect(parseDryRunArguments([...base, '--removed-speed', '8']).removedSpeed).toBe(8);
    for (const value of ['1', '65', '2.5', '8x', ''])
      expect(() => parseDryRunArguments([...base, '--removed-speed', value])).toThrow(UsageError);
    const mute = ['--removed-audio', 'mute'];
    expect(parseDryRunArguments([...base, '--removed-speed', '8', ...mute]).muteRemoved).toBe(true);
    expect(
      parseDryRunArguments([...base, '--removed-speed', '8', '--removed-audio', 'speed'])
        .muteRemoved,
    ).toBe(false);
    expect(() => parseDryRunArguments([...base, ...mute])).toThrow(/requires --removed-speed/);
    expect(() =>
      parseDryRunArguments([...base, '--removed-speed', '8', '--removed-audio', 'keep']),
    ).toThrow(/speed or mute/);
    expect(() =>
      parseDryRunArguments([...base, '--removed-speed', '8', '--report', 'edl']),
    ).toThrow(/--report edl/);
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

  it('explains what happens to the sound when fast-forwarding', async () => {
    const stderr = vi.fn();
    const describeTracks = vi.fn();
    const status = await runDryRunCli(
      [...base, '--removed-speed', '8'],
      '1',
      { stdout: vi.fn(), stderr },
      () => Promise.reject(new Error('stop here')),
      describeTracks,
      () => Promise.resolve({ lines: ['[removed-audio] note'], silent: false }),
    );
    expect(status).toBe(1);
    expect(stderr.mock.calls[0]).toEqual(['[removed-audio] note\n']);
    expect(describeTracks).not.toHaveBeenCalled();
  });

  it('emits video EDL instead of JSON when requested', async () => {
    const report = buildReport({
      tool: { name: 'test', version: '1' },
      path: 'clip.mp4',
      totalFrames: 60,
      timebase: { num: 30, den: 1 },
      mode: { requested: 'motion', used: 'motion' },
      settings: {},
      kept: [{ start: 0, end: 30 }],
    });
    const stdout = vi.fn();
    const stderr = vi.fn();
    expect(
      await runDryRunCli([...base, '--report', 'edl'], '1', { stdout, stderr }, () =>
        Promise.resolve(report),
      ),
    ).toBe(0);
    expect(stdout.mock.calls[0]?.[0]).toContain('FCM: NON-DROP FRAME');
    expect(stderr.mock.calls.some(([text]) => String(text).includes('video-only'))).toBe(true);
  });

  describe('--report-file', () => {
    let directory = '';
    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'hwvac report 日本語 '));
    });
    afterEach(async () => {
      await rm(directory, { recursive: true, force: true });
    });
    const report = buildReport({
      tool: { name: 'test', version: '1' },
      path: '録画.mp4',
      totalFrames: 60,
      timebase: { num: 60, den: 1 },
      mode: { requested: 'motion', used: 'motion' },
      settings: {},
      kept: [{ start: 0, end: 30 }],
    });

    it.each(['json', 'edl'])('writes %s as UTF-8 and leaves stdout empty', async (format) => {
      const path = join(directory, `結果.${format}`);
      const stdout = vi.fn();
      const args = [...base, '--report', format, '--report-file', path];
      expect(
        await runDryRunCli(args, '1', { stdout, stderr: vi.fn() }, () => Promise.resolve(report)),
      ).toBe(0);
      expect(stdout).not.toHaveBeenCalled();
      expect(await readFile(path, 'utf8')).toContain('録画.mp4');
    });

    it('refuses an existing file or missing folder before analysis', async () => {
      const existing = join(directory, 'existing.json');
      await writeFile(existing, 'keep me');
      const analyze = vi.fn();
      for (const path of [existing, join(directory, 'missing', 'report.json')]) {
        const args = [...base, '--report-file', path];
        expect(await runDryRunCli(args, '1', { stdout: vi.fn(), stderr: vi.fn() }, analyze)).toBe(
          1,
        );
      }
      expect(analyze).not.toHaveBeenCalled();
      expect(await readFile(existing, 'utf8')).toBe('keep me');
    });

    it('does not replace a file created during analysis', async () => {
      const path = join(directory, 'late.json');
      const io = { stdout: vi.fn(), stderr: vi.fn() };
      const status = await runDryRunCli([...base, '--report-file', path], '1', io, async () => {
        await writeFile(path, 'keep me');
        return report;
      });
      expect(status).toBe(1);
      expect(await readFile(path, 'utf8')).toBe('keep me');
    });
  });

  it('uses the same tool environment variables as doctor, below explicit flags', () => {
    vi.stubEnv('HWVAC_FFMPEG', '/env/ffmpeg');
    vi.stubEnv('HWVAC_FFPROBE', '/env/ffprobe');
    try {
      expect(parseDryRunArguments([...base, '--ffprobe', '/flag/ffprobe'])).toMatchObject({
        ffmpeg: '/env/ffmpeg',
        ffprobe: '/flag/ffprobe',
      });
      vi.stubEnv('HWVAC_FFMPEG', '');
      expect(() => parseDryRunArguments(base)).toThrow(UsageError);
    } finally {
      vi.unstubAllEnvs();
    }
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
