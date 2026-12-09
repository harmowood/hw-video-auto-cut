import {
  lstat,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverInputs } from '../../src/input/discover.js';

// Model a filesystem with adjacent IDs that collide when converted to JS numbers.
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    lstat: async (...args: Parameters<typeof fs.lstat>) => {
      const stats = await fs.lstat(...args);
      const name = String(args[0]);
      if (name.endsWith('large-id-a.mp4') || name.endsWith('large-id-b.mp4')) {
        const ino = 2n ** 53n + (name.endsWith('large-id-b.mp4') ? 1n : 0n);
        Object.assign(stats, { ino: args[1]?.bigint ? ino : Number(ino) });
      }
      return stats;
    },
  };
});

let work = '';
let input = '';
const put = async (path: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, 'source bytes');
};
beforeEach(async () => {
  work = await realpath(await mkdtemp(join(tmpdir(), 'hwvac discovery ')));
  input = join(work, '入力 videos');
  await mkdir(input);
});
afterEach(async () => {
  await rm(work, { recursive: true, force: true });
});

describe('input discovery and output planning', () => {
  it('plans a single file without creating outputs or changing input', async () => {
    const path = join(input, '日本語 recording.MKV');
    await put(path);
    const before = await readFile(path);
    const result = await discoverInputs(path);
    expect(result).toEqual({
      jobs: [{ input: path, output: join(input, 'auto-cut', '日本語 recording.cut.mp4') }],
      failures: [],
    });
    expect(await readFile(path)).toEqual(before);
    expect(await readdir(input)).toEqual(['日本語 recording.MKV']);
  });

  it('selects supported extensions, defaults to non-recursive, and sorts deterministically', async () => {
    for (const name of ['z.WEBM', 'a.mp4', 'b.MOV', 'readme.txt', 'sub/nested.mkv'])
      await put(join(input, name));
    const result = await discoverInputs(input);
    expect(result.jobs.map((j) => j.input)).toEqual(
      ['a.mp4', 'b.MOV', 'z.WEBM'].map((name) => join(input, name)),
    );
    expect(result.failures).toEqual([]);
  });

  it('preserves relative directories with a custom output root', async () => {
    await put(join(input, 'a', 'b', 'clip.mp4'));
    const outputDirectory = join(work, 'edited');
    const result = await discoverInputs(input, { recursive: true, outputDirectory });
    expect(result.jobs).toEqual([
      {
        input: join(input, 'a', 'b', 'clip.mp4'),
        output: join(outputDirectory, 'a', 'b', 'clip.cut.mp4'),
      },
    ]);
    await expect(lstat(outputDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('excludes default/custom output trees, generated files and temporary files', async () => {
    for (const name of [
      'keep.mp4',
      'clip.cut.mp4',
      '.hwvac-work.mp4',
      'clip.tmp.mp4',
      'auto-cut/old.mp4',
      'sub/auto-cut/old.mp4',
      'edited/deep/old.mp4',
    ])
      await put(join(input, name));
    const result = await discoverInputs(input, {
      recursive: true,
      outputDirectory: join(input, 'edited'),
    });
    expect(result.jobs.map((j) => j.input)).toEqual([join(input, 'keep.mp4')]);
    expect(result.failures).toEqual([]);
  });

  it('rejects every contender for a same-stem output and continues other jobs', async () => {
    for (const name of ['same.mp4', 'same.mkv', 'good.mov']) await put(join(input, name));
    const result = await discoverInputs(input);
    expect(result.jobs.map((j) => j.input)).toEqual([join(input, 'good.mov')]);
    expect(result.failures).toHaveLength(2);
    expect(result.failures.every((f) => f.code === 'collision')).toBe(true);
  });

  it('detects planned output case collisions portably', async () => {
    await put(join(input, 'Clip.mp4'));
    await put(join(input, 'clip.mkv'));
    const result = await discoverInputs(input);
    expect(result.jobs).toEqual([]);
    expect(result.failures.map((f) => f.code)).toEqual(['collision', 'collision']);
  });

  it('rejects existing outputs including directories, leaving them untouched', async () => {
    await put(join(input, 'first.mp4'));
    await put(join(input, 'second.mp4'));
    await put(join(input, 'auto-cut', 'first.cut.mp4'));
    await mkdir(join(input, 'auto-cut', 'second.cut.mp4'));
    const result = await discoverInputs(input);
    expect(result.jobs).toEqual([]);
    expect(result.failures.map((f) => f.code)).toEqual(['collision', 'collision']);
    expect(await readFile(join(input, 'auto-cut', 'first.cut.mp4'), 'utf8')).toBe('source bytes');
  });

  it('allows a single source to use its own directory for output', async () => {
    const path = join(input, 'clip.mp4');
    await put(path);
    expect(await discoverInputs(path, { outputDirectory: input })).toEqual({
      jobs: [{ input: path, output: join(input, 'clip.cut.mp4') }],
      failures: [],
    });
  });

  it('rejects an output directory equal to or above the source root', async () => {
    await put(join(input, 'clip.mp4'));
    for (const outputDirectory of [input, work]) {
      const result = await discoverInputs(input, { recursive: true, outputDirectory });
      expect(result.jobs).toEqual([]);
      expect(result.failures[0]?.code).toBe('unsafe-output');
    }
  });

  it('rejects a file used as the output directory', async () => {
    await put(join(input, 'clip.mp4'));
    const outputDirectory = join(work, 'not-a-directory');
    await put(outputDirectory);
    const result = await discoverInputs(input, { outputDirectory });
    expect(result.jobs).toEqual([]);
    expect(result.failures[0]?.code).toBe('unsafe-output');
  });

  it('reports unsupported/missing explicit inputs rather than throwing', async () => {
    await put(join(input, 'note.txt'));
    await put(join(input, 'old.cut.mp4'));
    for (const name of ['note.txt', 'old.cut.mp4'])
      expect((await discoverInputs(join(input, name))).failures[0]?.code).toBe('unsupported');
    expect((await discoverInputs(join(input, 'missing.mp4'))).failures[0]?.code).toBe('input');
  });

  it('distinguishes adjacent file IDs beyond safe integer precision', async () => {
    await put(join(input, 'large-id-a.mp4'));
    await put(join(input, 'large-id-b.mp4'));
    const result = await discoverInputs(input);
    expect(result.failures).toEqual([]);
    expect(result.jobs).toHaveLength(2);
  });

  it('detects duplicate hard-linked inputs', async () => {
    await put(join(input, 'a.mp4'));
    await link(join(input, 'a.mp4'), join(input, 'b.mp4'));
    const result = await discoverInputs(input);
    expect(result.jobs).toHaveLength(1);
    expect(result.failures[0]?.code).toBe('duplicate-input');
  });

  // Windows directory junctions need no developer-mode privileges, unlike file symlinks.
  it('does not follow directory links or cycles', async () => {
    await put(join(input, 'clip.mp4'));
    await symlink(input, join(input, 'cycle'), process.platform === 'win32' ? 'junction' : 'dir');
    const result = await discoverInputs(input, { recursive: true });
    expect(result.jobs).toHaveLength(1);
    expect(result.failures).toEqual([]);
    expect((await discoverInputs(join(input, 'cycle'))).failures[0]?.code).toBe('input');
  });

  it('rejects output-parent symlinks escaping the configured output tree', async () => {
    await put(join(input, 'sub', 'clip.mp4'));
    const outputDirectory = join(work, 'output');
    const elsewhere = join(work, 'elsewhere');
    await mkdir(outputDirectory);
    await mkdir(elsewhere);
    await symlink(
      elsewhere,
      join(outputDirectory, 'sub'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const result = await discoverInputs(input, { recursive: true, outputDirectory });
    expect(result.jobs).toEqual([]);
    expect(result.failures[0]?.code).toBe('unsafe-output');
  });
  it('detects canonical output collisions through directory aliases', async () => {
    await put(join(input, 'a', 'clip.mp4'));
    await put(join(input, 'b', 'clip.mkv'));
    const outputDirectory = join(work, 'output');
    await mkdir(join(outputDirectory, 'a'), { recursive: true });
    await symlink(
      join(outputDirectory, 'a'),
      join(outputDirectory, 'b'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const result = await discoverInputs(input, { recursive: true, outputDirectory });
    expect(result.jobs).toEqual([]);
    expect(result.failures.map((f) => f.code)).toEqual(['collision', 'collision']);
  });
});
