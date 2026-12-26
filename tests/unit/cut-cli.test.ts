import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCutArguments, runCutCli } from '../../src/cli/cut.js';
import { parseDryRunArguments, UsageError } from '../../src/cli/dry-run.js';
import { buildReport } from '../../src/report/report.js';
import type { Interval } from '../../src/core/intervals.js';

const thresholds = ['--motion-threshold', '0.02', '--audio-threshold', '4%'];
const reportFor = (
  path: string,
  kept: Interval[] = [{ start: 10, end: 40 }],
  removedSpeed?: number,
) =>
  buildReport({
    tool: { name: 'test', version: '1' },
    path,
    totalFrames: 60,
    timebase: { num: 60, den: 1 },
    mode: { requested: 'auto', used: 'combined' },
    settings: {},
    kept,
    ...(removedSpeed === undefined ? {} : { removedSpeed }),
  });
describe('cut arguments', () => {
  it('separates the options of cutting and dry-run', () => {
    expect(
      parseCutArguments(['folder', ...thresholds, '--recursive', '--output-dir', 'out']),
    ).toMatchObject({ recursive: true, outputDirectory: 'out', analysis: { file: 'folder' } });
    for (const extra of [
      ['--report', 'json'],
      ['--report-file', 'a.json'],
      ['--drop-frame', '--report', 'edl'],
      ['--output-dir', ' '],
    ])
      expect(() => parseCutArguments(['a.mp4', ...thresholds, ...extra])).toThrow(UsageError);
    for (const extra of [['--recursive'], ['--output-dir', 'out']])
      expect(() => parseDryRunArguments(['a.mp4', '--dry-run', ...thresholds, ...extra])).toThrow(
        UsageError,
      );
  });
});

describe('cut command', () => {
  let directory = '';
  let out: string[] = [];
  let err: string[] = [];
  const io = {
    stdout: (text: string) => void out.push(text),
    stderr: (text: string) => void err.push(text),
  };
  const analyze = vi.fn((request: { file: string }) => Promise.resolve(reportFor(request.file)));
  const render = vi.fn(async (_input: string, output: string) => {
    await writeFile(output, 'video');
    return {
      output,
      keptFrames: 30,
      outputFrames: 30,
      filledFrames: 0,
      audioStream: 1,
      allKept: false,
    };
  });
  const describeTracks = vi.fn(() => Promise.resolve<string[]>([]));
  const inspectAudio = vi.fn(() => Promise.resolve({ lines: ['[note]'], silent: true }));
  const run = (args: string[], signal?: AbortSignal) =>
    runCutCli([...args, ...thresholds], '1', io, {
      analyze,
      render,
      describeTracks,
      inspectAudio,
      ...(signal === undefined ? {} : { signal }),
    });

  beforeEach(async () => {
    vi.clearAllMocks();
    out = [];
    err = [];
    directory = await mkdtemp(join(tmpdir(), 'hwvac cut 日本語 '));
    await writeFile(join(directory, 'a.mp4'), 'a');
    await writeFile(join(directory, 'b.mkv'), 'b');
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('passes the analyzed frames to the renderer and prints the output path', async () => {
    expect(await run([join(directory, 'a.mp4'), '--audio-stream', '0'])).toBe(0);
    expect(render).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('a.mp4'),
      expect.stringContaining(join('auto-cut', 'a.cut.mp4')),
      [{ start: 10, end: 40 }],
      expect.objectContaining({
        totalFrames: 60,
        timebase: expect.objectContaining({ num: 60, den: 1 }) as unknown,
        audioStream: 0,
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('a.cut.mp4');
  });

  it('continues a folder after a failure, exits 1 and removes the empty output folder', async () => {
    render.mockRejectedValueOnce(new Error('encoder failed'));
    expect(await run([directory])).toBe(1);
    expect(render).toHaveBeenCalledTimes(2);
    expect(err.join('')).toContain('encoder failed');
    expect(await readdir(join(directory, 'auto-cut'))).toEqual(['b.cut.mp4']);

    render.mockRejectedValueOnce(new Error('encoder failed'));
    const nested = join(directory, 'new', 'nested');
    expect(await run([join(directory, 'a.mp4'), '--output-dir', nested])).toBe(1);
    expect(await readdir(directory)).not.toContain('new');
  });

  it('never analyzes a video whose output already exists', async () => {
    await mkdir(join(directory, 'auto-cut'));
    await writeFile(join(directory, 'auto-cut', 'a.cut.mp4'), 'keep me');
    expect(await run([join(directory, 'a.mp4')])).toBe(1);
    expect(analyze).not.toHaveBeenCalled();
  });

  it('writes nothing when everything would be removed', async () => {
    analyze.mockResolvedValueOnce(reportFor('a.mp4', []));
    expect(await run([join(directory, 'a.mp4')])).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual(['a.mp4', 'b.mkv']);
  });

  it('fast-forwards removed parts, even when nothing is kept', async () => {
    analyze.mockResolvedValueOnce(reportFor('a.mp4', [], 8));
    expect(await run([join(directory, 'a.mp4'), '--removed-speed', '8'])).toBe(0);
    expect(render).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.anything(),
      [],
      expect.objectContaining({ removedSpeed: 8, dropAudio: true }),
    );
    expect(err.join('')).toContain('the rest at 8x (8 frames in total)');
    expect(describeTracks).not.toHaveBeenCalled();
  });

  it('keeps the sound of a fast-forwarded video, muted on request', async () => {
    inspectAudio.mockResolvedValue({ lines: ['[note]'], silent: false });
    const args = ['--removed-speed', '8', '--removed-audio'];
    for (const [index, sound] of ['mute', 'speed'].entries()) {
      const output = join(directory, sound);
      const file = join(directory, 'a.mp4');
      expect(await run([file, ...args, sound, '--output-dir', output])).toBe(0);
      expect(render.mock.calls[index]).toContainEqual(
        expect.objectContaining({ dropAudio: false, muteRemoved: sound === 'mute' }),
      );
    }
    expect(err.join('')).toContain('[note]');
  });

  it('describes the audio tracks before the analysis', async () => {
    describeTracks.mockResolvedValueOnce(['[audio-tracks] two', '  * 0']);
    analyze.mockImplementationOnce((request) => {
      expect(err.join('')).toContain('[audio-tracks] two\n  * 0\n');
      return Promise.resolve(reportFor(request.file));
    });
    expect(await run([join(directory, 'a.mp4')])).toBe(0);
    expect(analyze).toHaveBeenCalledOnce();
  });

  it('stops the remaining videos when interrupted', async () => {
    const controller = new AbortController();
    render.mockImplementationOnce(() => {
      controller.abort();
      return Promise.reject(new Error('aborted'));
    });
    expect(await run([directory], controller.signal)).toBe(130);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('reports usage errors with exit 2 before analysis', async () => {
    for (const args of [
      [directory, '--keep', '0-1'],
      [join(directory, 'a.mp4'), '--recursive'],
      [join(directory, 'a.mp4'), '--unknown'],
      [],
    ])
      expect(await run(args)).toBe(2);
    expect(analyze).not.toHaveBeenCalled();
  });

  it('fails for a missing input and an empty folder', async () => {
    await mkdir(join(directory, 'empty'));
    expect(await run([join(directory, 'missing.mp4')])).toBe(1);
    expect(await run([join(directory, 'empty')])).toBe(1);
  });
});
