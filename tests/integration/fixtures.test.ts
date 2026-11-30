import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FFPROBE, run } from '../helpers/exec.js';
import { generateFixtures, type Fixture } from '../helpers/fixtures.js';

interface ProbeStream {
  codec_type: string;
}
interface ProbeResult {
  streams: ProbeStream[];
  format: { duration: string };
}

async function probe(file: string): Promise<ProbeResult> {
  const out = await run(FFPROBE, [
    '-v',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    file,
  ]);
  return JSON.parse(out) as ProbeResult;
}

describe('generated test media', () => {
  let directory = '';
  let fixtures: Fixture[] = [];

  beforeAll(async () => {
    // Include a space and a Japanese name to exercise path handling too.
    directory = await mkdtemp(join(tmpdir(), 'hwvac 試験 '));
    fixtures = await generateFixtures(directory);
  }, 120_000);

  afterAll(async () => {
    if (directory !== '') await rm(directory, { recursive: true, force: true });
  });

  it('creates small files', async () => {
    expect(fixtures.length).toBeGreaterThan(0);
    for (const fixture of fixtures) {
      const info = await stat(fixture.file);
      expect(info.size, fixture.file).toBeGreaterThan(0);
      expect(info.size, fixture.file).toBeLessThan(200_000);
    }
  });

  it('has the documented streams and durations', async () => {
    for (const fixture of fixtures) {
      const result = await probe(fixture.file);
      const video = result.streams.filter((s) => s.codec_type === 'video').length;
      const audio = result.streams.filter((s) => s.codec_type === 'audio').length;
      expect(video, `${fixture.file} video streams`).toBe(fixture.videoStreams);
      expect(audio, `${fixture.file} audio streams`).toBe(fixture.audioStreams);
      expect(Number(result.format.duration), `${fixture.file} duration`).toBeCloseTo(
        fixture.durationSeconds,
        0,
      );
    }
  });
});
