import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { expect, it } from 'vitest';
import { watchRecordings } from '../../src/watch/recordings.js';

it('checks completion, skips output trees and continues after a job failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hwvac queue '));
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, 3000);
  try {
    await mkdir(join(directory, 'auto-cut'));
    await writeFile(join(directory, 'auto-cut', 'previous.mp4'), 'previous');
    await writeFile(join(directory, 'a.mp4'), 'recording a');
    await writeFile(join(directory, 'b.mp4'), 'recording b');
    const attempted: string[] = [];
    const failures: unknown[] = [];
    let aChecks = 0;
    await watchRecordings(directory, {
      signal: abort.signal,
      scanIntervalMs: 5,
      recursive: true,
      isComplete: (path) => {
        if (basename(path) === 'a.mp4') return Promise.resolve(++aChecks > 1);
        return Promise.resolve(true);
      },
      process: async ({ input }) => {
        attempted.push(basename(input));
        expect(await readFile(input, 'utf8')).toMatch(/^recording/);
        if (basename(input) === 'b.mp4') throw new Error('simulated render failure');
        abort.abort();
      },
      onFailure: (_, error) => {
        failures.push(error);
      },
    });
    expect(attempted).toEqual(['b.mp4', 'a.mp4']);
    expect(failures).toEqual([new Error('simulated render failure')]);
  } finally {
    clearTimeout(timer);
    await rm(directory, { recursive: true, force: true });
  }
});

it('recognizes its own output but reports pre-existing output collisions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hwvac queue '));
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, 3000);
  try {
    const out = join(directory, 'auto-cut');
    await mkdir(out);
    for (const name of ['a.mp4', 'b.mp4', 'z.mp4']) await writeFile(join(directory, name), name);
    await writeFile(join(out, 'b.cut.mp4'), 'existing');
    const failures: string[] = [];
    const existing: string[] = [];
    const jobs: string[] = [];
    let polls = 0;
    await watchRecordings(directory, {
      signal: abort.signal,
      scanIntervalMs: 5,
      isComplete: (path) => {
        if (basename(path) === 'z.mp4') {
          if (++polls === 3) abort.abort();
          return Promise.reject(new Error('completion unavailable'));
        }
        return Promise.resolve(true);
      },
      process: async (job) => {
        jobs.push(basename(job.input));
        await writeFile(job.output, 'rendered');
      },
      onExistingOutput: (path) => {
        existing.push(basename(path));
      },
      onFailure: (path) => {
        failures.push(basename(path));
      },
    });
    expect(polls).toBe(3);
    expect(jobs).toEqual(['a.mp4']);
    expect(existing).toEqual(['b.mp4']);
    expect(failures).toEqual(['z.mp4']);
  } finally {
    clearTimeout(timer);
    await rm(directory, { recursive: true, force: true });
  }
});
