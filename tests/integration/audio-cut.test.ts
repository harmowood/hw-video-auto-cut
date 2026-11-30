import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAudioCutGraph } from '../../src/adapters/ffmpeg-audio-filter.js';
import { FFMPEG } from '../helpers/exec.js';
import { generateFixtures, type Fixture } from '../helpers/fixtures.js';

const execFileAsync = promisify(execFile);
const tb30 = { num: 30, den: 1 };

/** Decode the kept audio to mono 16-bit samples at 48 kHz. */
async function render(file: string, graph: string, output: string): Promise<Int16Array> {
  const { stdout } = await execFileAsync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-filter_complex',
      graph,
      '-map',
      output,
      '-ac',
      '1',
      '-ar',
      '48000',
      '-f',
      's16le',
      'pipe:1',
    ],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  return new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 2));
}

describe('audio cut graph with FFmpeg', () => {
  let directory = '';
  let fixtures: Fixture[] = [];
  const toneBursts = (): string => {
    const found = fixtures.find((f) => f.file.endsWith('tone-bursts.mp4'));
    if (found === undefined) throw new Error('missing fixture');
    return found.file;
  };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac 音 '));
    fixtures = await generateFixtures(directory);
  }, 120_000);

  afterAll(async () => {
    if (directory !== '') await rm(directory, { recursive: true, force: true });
  });

  // Frames 16-25 (0.533-0.867 s) lie inside the 440 Hz tone, where the waveform is far from zero
  // at both cut points, so joining without a fade would click.
  const inside = [{ start: 16, end: 26 }];

  it('starts and ends the cut near silence when fades are on', async () => {
    const result = buildAudioCutGraph(inside, tb30, { totalFrames: 120 });
    if (result === undefined) throw new Error('no graph');
    const samples = await render(toneBursts(), result.graph, result.output);
    expect(samples.length).toBeGreaterThan(15_000);
    expect(samples.length).toBeLessThan(17_000);
    expect(Math.abs(samples[0] ?? 0)).toBeLessThan(200);
    expect(Math.abs(samples[samples.length - 1] ?? 0)).toBeLessThan(200);
  });

  it('would start and end with a jump without fades (what the fades prevent)', async () => {
    const result = buildAudioCutGraph(inside, tb30, { totalFrames: 120, fadeSeconds: 0 });
    if (result === undefined) throw new Error('no graph');
    const samples = await render(toneBursts(), result.graph, result.output);
    const edge = Math.max(Math.abs(samples[0] ?? 0), Math.abs(samples[samples.length - 1] ?? 0));
    // FFmpeg's `sine` source has an amplitude of 1/8 and the fixture halves it, so the peak is about
    // 2048; at frame 16 the phase is 240 degrees (sin = -0.87), giving an edge of about 1770.
    expect(edge).toBeGreaterThan(1000);
  });

  it('keeps the total length of several intervals', async () => {
    const result = buildAudioCutGraph(
      [
        { start: 0, end: 15 },
        { start: 100, end: 120 },
      ],
      tb30,
      { totalFrames: 120 },
    );
    if (result === undefined) throw new Error('no graph');
    expect(result.keptFrames).toBe(35);
    const samples = await render(toneBursts(), result.graph, result.output);
    // 35 frames at 30 fps = 1.1667 s = 56,000 samples at 48 kHz.
    expect(Math.abs(samples.length - 56_000)).toBeLessThan(200);
  });
});
