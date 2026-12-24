import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cacheKey,
  cachedLevels,
  clearCache,
  decodeLevels,
  defaultCacheDirectory,
  encodeLevels,
  pruneCache,
  readLevels,
  writeLevels,
  type CacheRequest,
} from '../../src/adapters/level-cache.js';

let work = '';
let input = '';
let cacheDir = '';

beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'hwvac キャッシュ '));
  input = join(work, '入力 video.mp4');
  cacheDir = join(work, 'cache');
  await writeFile(input, 'not really a video');
});

afterEach(async () => {
  await rm(work, { recursive: true, force: true });
});

const request = (overrides: Partial<CacheRequest> = {}): CacheRequest => ({
  file: input,
  kind: 'motion',
  params: { fps: 30, width: 400, blur: 9, stream: 0 },
  ...overrides,
});

describe('defaultCacheDirectory', () => {
  it('follows the platform conventions and the override', () => {
    // The override is made absolute for the platform the tests run on ('/tmp/x' becomes 'D:\tmp\x' on Windows).
    expect(defaultCacheDirectory({ HWVAC_CACHE_DIR: '/tmp/x' }, 'linux', '/h')).toBe(
      resolve('/tmp/x'),
    );
    expect(defaultCacheDirectory({}, 'linux', '/h')).toBe(join('/h', '.cache', 'hwvac'));
    expect(defaultCacheDirectory({ XDG_CACHE_HOME: '/x' }, 'linux', '/h')).toBe(
      join('/x', 'hwvac'),
    );
    expect(defaultCacheDirectory({}, 'darwin', '/Users/a')).toBe(
      join('/Users/a', 'Library', 'Caches', 'hwvac'),
    );
    expect(defaultCacheDirectory({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\Users\\a')).toBe(
      join('C:\\L', 'hwvac', 'cache'),
    );
  });
});

describe('encodeLevels / decodeLevels', () => {
  it('round-trips levels, including the 16-bit limits', () => {
    const levels = [0, 1, 65535, 12345];
    expect(decodeLevels(encodeLevels(levels))).toEqual(levels);
    expect(decodeLevels(encodeLevels([]))).toEqual([]);
  });
  it('is compact: two bytes per level plus a 12-byte header', () => {
    expect(encodeLevels(new Array<number>(1000).fill(7)).length).toBe(12 + 2000);
  });
  it('rejects levels that do not fit 16 bits', () => {
    expect(() => encodeLevels([65536])).toThrow();
    expect(() => encodeLevels([-1])).toThrow();
    expect(() => encodeLevels([1.5])).toThrow();
  });
  it('treats damaged data as a miss', () => {
    const good = encodeLevels([1, 2, 3]);
    expect(decodeLevels(good.subarray(0, good.length - 1))).toBeUndefined();
    expect(decodeLevels(Buffer.from('nope'))).toBeUndefined();
    const other = Buffer.from(good);
    other.writeUInt8(99, 4);
    expect(decodeLevels(other)).toBeUndefined();
  });
});

describe('cacheKey', () => {
  it('is stable and independent of the order of parameters', async () => {
    const a = await cacheKey(request({ params: { fps: 30, blur: 9 } }));
    const b = await cacheKey(request({ params: { blur: 9, fps: 30 } }));
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it('changes with the parameters, the kind, and the input file', async () => {
    const base = await cacheKey(request());
    expect(
      await cacheKey(request({ params: { fps: 30, width: 400, blur: 8, stream: 0 } })),
    ).not.toBe(base);
    expect(await cacheKey(request({ kind: 'audio' }))).not.toBe(base);
    await writeFile(input, 'a different, longer content');
    expect(await cacheKey(request())).not.toBe(base);
  });
  it('changes when only the modification time changes', async () => {
    const base = await cacheKey(request());
    await utimes(input, new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(await cacheKey(request())).not.toBe(base);
  });
});

describe('cachedLevels', () => {
  it('computes once and then serves the cached levels', async () => {
    let calls = 0;
    const compute = (): Promise<number[]> => {
      calls++;
      return Promise.resolve([5, 6, 7]);
    };
    expect(await cachedLevels(request(), compute, { directory: cacheDir })).toEqual([5, 6, 7]);
    expect(await cachedLevels(request(), compute, { directory: cacheDir })).toEqual([5, 6, 7]);
    expect(calls).toBe(1);
  });
  it('recomputes when a parameter or the file changed', async () => {
    let calls = 0;
    const compute = (): Promise<number[]> => {
      calls++;
      return Promise.resolve([calls]);
    };
    await cachedLevels(request(), compute, { directory: cacheDir });
    await cachedLevels(request({ params: { fps: 25 } }), compute, { directory: cacheDir });
    await writeFile(input, 'changed');
    await cachedLevels(request(), compute, { directory: cacheDir });
    expect(calls).toBe(3);
  });
  it('does not touch the cache when disabled (--no-cache)', async () => {
    let calls = 0;
    const compute = (): Promise<number[]> => {
      calls++;
      return Promise.resolve([1]);
    };
    await cachedLevels(request(), compute, { directory: cacheDir, enabled: false });
    await cachedLevels(request(), compute, { directory: cacheDir, enabled: false });
    expect(calls).toBe(2);
    await expect(readdir(cacheDir)).rejects.toThrow();
  });
  it('stores nothing when the analysis fails', async () => {
    await expect(
      cachedLevels(request(), () => Promise.reject(new Error('ffmpeg failed')), {
        directory: cacheDir,
      }),
    ).rejects.toThrow('ffmpeg failed');
    expect(await clearCache(cacheDir)).toBe(0);
  });
  it('still returns the levels when the cache cannot be written', async () => {
    const blocked = join(work, 'blocked');
    await writeFile(blocked, 'a file where the directory should be');
    const levels = await cachedLevels(request(), () => Promise.resolve([9]), {
      directory: join(blocked, 'x'),
    });
    expect(levels).toEqual([9]);
  });
  it('lets the analysis report a missing input file', async () => {
    const missing = request({ file: join(work, 'nope.mp4') });
    await expect(
      cachedLevels(missing, () => Promise.reject(new Error('no such file')), {
        directory: cacheDir,
      }),
    ).rejects.toThrow('no such file');
  });
  it('replaces a damaged entry', async () => {
    const key = await cacheKey(request());
    await mkdir(cacheDir, { recursive: true });
    await writeFile(join(cacheDir, `${key}.levels`), 'garbage');
    expect(await readLevels(cacheDir, key)).toBeUndefined();
    expect(
      await cachedLevels(request(), () => Promise.resolve([4]), { directory: cacheDir }),
    ).toEqual([4]);
    expect(await readLevels(cacheDir, key)).toEqual([4]);
  });
});

describe('pruneCache and clearCache', () => {
  it('removes the oldest entries until the directory fits the limit', async () => {
    for (const [i, name] of ['a', 'b', 'c'].map((c) => c.repeat(64)).entries()) {
      await writeLevels(cacheDir, name, new Array<number>(100).fill(i));
      const when = new Date(2020, 0, 1 + i);
      await utimes(join(cacheDir, `${name}.levels`), when, when);
    }
    const size = (await stat(join(cacheDir, 'a'.repeat(64) + '.levels'))).size; // 212 bytes each
    expect(await pruneCache(cacheDir, size * 2)).toBe(1);
    expect((await readdir(cacheDir)).sort()).toEqual(
      ['b', 'c'].map((c) => c.repeat(64) + '.levels'),
    );
    expect(await pruneCache(cacheDir, size * 2)).toBe(0);
  });
  it('keeps the cache within the size limit while caching', async () => {
    const one = encodeLevels([1, 2, 3]).length;
    await cachedLevels(request(), () => Promise.resolve([1, 2, 3]), {
      directory: cacheDir,
      maxBytes: one,
    });
    await writeFile(input, 'second version of the file');
    await cachedLevels(request(), () => Promise.resolve([4, 5, 6]), {
      directory: cacheDir,
      maxBytes: one,
    });
    expect((await readdir(cacheDir)).filter((n) => n.endsWith('.levels'))).toHaveLength(1);
  });
  it('clears everything, and an empty or missing directory is fine', async () => {
    await writeLevels(cacheDir, 'a'.repeat(64), [1]);
    await writeLevels(cacheDir, 'b'.repeat(64), [2]);
    await writeFile(join(cacheDir, 'other.tmp'), 'keep');
    await writeFile(join(cacheDir, 'other.levels'), 'keep');
    expect(await clearCache(cacheDir)).toBe(2);
    await pruneCache(cacheDir, 0);
    expect((await readdir(cacheDir)).sort()).toEqual(['other.levels', 'other.tmp']);
    expect(await clearCache(cacheDir)).toBe(0);
    expect(await pruneCache(join(work, 'does-not-exist'))).toBe(0);
  });
  it('leaves no temporary files behind', async () => {
    await writeLevels(cacheDir, 'k', [1, 2]);
    expect((await readdir(cacheDir)).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});
