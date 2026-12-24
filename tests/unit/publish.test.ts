import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publishExclusive } from '../../src/render/publish.js';

const failingLink = (code: string) => () =>
  Promise.reject(Object.assign(new Error(`link failed: ${code}`), { code }));

describe('exclusive publication', () => {
  let directory = '';
  let temporary = '';
  let target = '';
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac publish '));
    await mkdir(join(directory, 'private'));
    temporary = join(directory, 'private', 'output.mp4');
    target = join(directory, 'result.mp4');
    await writeFile(temporary, 'video');
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('publishes with a hard link when available', async () => {
    await publishExclusive(temporary, target);
    expect(await readFile(target, 'utf8')).toBe('video');
  });

  it.each(['EPERM', 'ENOTSUP', 'EISDIR'])(
    'publishes without hard-link support (%s)',
    async (code) => {
      await publishExclusive(temporary, target, failingLink(code));
      expect(await readFile(target, 'utf8')).toBe('video');
      expect(await readdir(join(directory, 'private'))).toEqual([]);
    },
  );

  it('never replaces an existing file with either method', async () => {
    await writeFile(target, 'keep me');
    await expect(publishExclusive(temporary, target)).rejects.toThrow('EEXIST');
    await expect(publishExclusive(temporary, target, failingLink('EPERM'))).rejects.toThrow(
      'EEXIST',
    );
    expect(await readFile(target, 'utf8')).toBe('keep me');
  });

  it('lets exactly one of several fallback publishers win', async () => {
    const files = await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const path = join(directory, 'private', `${String(index)}.mp4`);
        await writeFile(path, `video ${String(index)}`);
        return path;
      }),
    );
    const results = await Promise.allSettled(
      files.map((path) => publishExclusive(path, target, failingLink('EPERM'))),
    );
    const winners = results.flatMap(({ status }, index) => (status === 'fulfilled' ? [index] : []));
    expect(winners).toHaveLength(1);
    expect(await readFile(target, 'utf8')).toBe(`video ${String(winners[0])}`);
  });

  it('removes its empty claim when the final rename fails', async () => {
    await expect(
      publishExclusive(join(directory, 'missing.mp4'), target, failingLink('EPERM')),
    ).rejects.toThrow('ENOENT');
    expect(await readdir(directory)).toEqual(['private']);
  });

  it('propagates link errors unrelated to filesystem support', async () => {
    await expect(publishExclusive(temporary, target, failingLink('ENOSPC'))).rejects.toThrow(
      'ENOSPC',
    );
    expect(await readdir(directory)).toEqual(['private']);
  });
});
