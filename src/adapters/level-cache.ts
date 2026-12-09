import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * A cache of analysis results (the per-frame levels) so that thresholds, margins, and minimum
 * durations can be tried again without analyzing the video again. See Issue #41.
 *
 * An entry is keyed by the input file (absolute path, size, modification time), the kind of
 * analysis, and every parameter that changes the result. A changed file or parameter gives a new
 * key; old entries are removed by `pruneCache` or `clearCache`. Levels are Unorm16 integers, stored
 * as 16-bit little-endian values behind a small header, so one hour at 30 fps takes about 430 KB.
 */
export const CACHE_FORMAT_VERSION = 1;
/** Default size limit of the cache directory. */
export const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

const MAGIC = Buffer.from('HWVL');
const HEADER_BYTES = 12; // magic (4) + version (1) + reserved (3) + count (4)
const EXTENSION = '.levels';

export type AnalysisKind = 'motion' | 'audio';

export interface CacheOptions {
  /** Cache directory; default: `defaultCacheDirectory()`. */
  readonly directory?: string;
  /** Set to false to neither read nor write the cache (the `--no-cache` option). */
  readonly enabled?: boolean;
  /** Size limit in bytes; the oldest entries are removed beyond it. */
  readonly maxBytes?: number;
}

export interface CacheRequest {
  readonly file: string;
  readonly kind: AnalysisKind;
  /** Every setting that changes the levels (timebase, stream, width, blur, region, ...). */
  readonly params: Readonly<Record<string, unknown>>;
}

/**
 * The per-user cache directory: `HWVAC_CACHE_DIR`, else `%LOCALAPPDATA%\hwvac\cache` on Windows,
 * `~/Library/Caches/hwvac` on macOS, and `$XDG_CACHE_HOME/hwvac` (default `~/.cache/hwvac`) elsewhere.
 */
export function defaultCacheDirectory(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  const override = env['HWVAC_CACHE_DIR'];
  if (override !== undefined && override !== '') return resolve(override);
  if (platform === 'win32') {
    return join(env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local'), 'hwvac', 'cache');
  }
  if (platform === 'darwin') return join(home, 'Library', 'Caches', 'hwvac');
  const xdg = env['XDG_CACHE_HOME'];
  return join(xdg !== undefined && xdg !== '' ? xdg : join(home, '.cache'), 'hwvac');
}

/** JSON with sorted object keys, so equal parameters always give the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

/** The cache key of a request, from the file's current path, size, and modification time. */
export async function cacheKey(request: CacheRequest): Promise<string> {
  const path = resolve(request.file);
  const info = await stat(path);
  const text = canonical({
    format: CACHE_FORMAT_VERSION,
    path,
    size: info.size,
    mtimeMs: Math.floor(info.mtimeMs),
    kind: request.kind,
    params: request.params,
  });
  return createHash('sha256').update(text).digest('hex');
}

function entryPath(directory: string, key: string): string {
  return join(directory, `${key}${EXTENSION}`);
}

export function encodeLevels(levels: readonly number[]): Buffer {
  const buffer = Buffer.alloc(HEADER_BYTES + levels.length * 2);
  MAGIC.copy(buffer, 0);
  buffer.writeUInt8(CACHE_FORMAT_VERSION, 4);
  buffer.writeUInt32LE(levels.length, 8);
  levels.forEach((level, i) => {
    if (!Number.isInteger(level) || level < 0 || level > 0xffff) {
      throw new Error(`Level ${String(level)} at ${String(i)} is not a 16-bit unsigned integer`);
    }
    buffer.writeUInt16LE(level, HEADER_BYTES + i * 2);
  });
  return buffer;
}

/** Decode an entry, or `undefined` if it is damaged or from another format version. */
export function decodeLevels(buffer: Buffer): number[] | undefined {
  if (buffer.length < HEADER_BYTES || !buffer.subarray(0, 4).equals(MAGIC)) return undefined;
  if (buffer.readUInt8(4) !== CACHE_FORMAT_VERSION) return undefined;
  const count = buffer.readUInt32LE(8);
  if (buffer.length !== HEADER_BYTES + count * 2) return undefined;
  const levels: number[] = new Array<number>(count);
  for (let i = 0; i < count; i++) levels[i] = buffer.readUInt16LE(HEADER_BYTES + i * 2);
  return levels;
}

export async function readLevels(directory: string, key: string): Promise<number[] | undefined> {
  const path = entryPath(directory, key);
  let buffer: Buffer;
  try {
    buffer = await readFile(path);
  } catch {
    return undefined;
  }
  const levels = decodeLevels(buffer);
  if (levels === undefined) await rm(path, { force: true }); // damaged or outdated: drop it
  return levels;
}

/** Write an entry atomically: a temporary file in the same directory, then a rename. */
export async function writeLevels(
  directory: string,
  key: string,
  levels: readonly number[],
): Promise<void> {
  await mkdir(directory, { recursive: true });
  const target = entryPath(directory, key);
  const temporary = `${target}.${String(process.pid)}.${String(Date.now())}.tmp`;
  try {
    await writeFile(temporary, encodeLevels(levels));
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

interface Entry {
  readonly path: string;
  readonly size: number;
  readonly mtimeMs: number;
}

async function entries(directory: string): Promise<Entry[]> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return [];
  }
  const found: Entry[] = [];
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.levels(?:\.\d+\.\d+\.tmp)?$/.test(name)) continue;
    const path = join(directory, name);
    try {
      const info = await stat(path);
      found.push({ path, size: info.size, mtimeMs: info.mtimeMs });
    } catch {
      // removed meanwhile
    }
  }
  return found;
}

/** Remove the oldest entries until the directory is within `maxBytes`. Returns how many were removed. */
export async function pruneCache(
  directory: string,
  maxBytes: number = DEFAULT_MAX_BYTES,
): Promise<number> {
  const all = (await entries(directory)).sort((a, b) => a.mtimeMs - b.mtimeMs);
  let total = all.reduce((sum, entry) => sum + entry.size, 0);
  let removed = 0;
  for (const entry of all) {
    if (total <= maxBytes) break;
    await rm(entry.path, { force: true });
    total -= entry.size;
    removed++;
  }
  return removed;
}

/** Remove every cache entry (the explicit delete command). Returns how many were removed. */
export async function clearCache(directory: string): Promise<number> {
  const all = await entries(directory);
  for (const entry of all) await rm(entry.path, { force: true });
  return all.length;
}

/**
 * The levels for a request: from the cache when present, otherwise from `compute`, which is then
 * stored. Nothing is stored when `compute` throws. A failing cache (a read-only or full disk)
 * never fails the analysis: the computed levels are returned anyway.
 */
export async function cachedLevels(
  request: CacheRequest,
  compute: () => Promise<number[]>,
  options: CacheOptions = {},
): Promise<number[]> {
  const {
    enabled = true,
    directory = defaultCacheDirectory(),
    maxBytes = DEFAULT_MAX_BYTES,
  } = options;
  if (!enabled) return compute();

  let key: string;
  try {
    key = await cacheKey(request);
  } catch {
    return compute(); // the file cannot be examined; let the analysis report the real problem
  }
  try {
    const hit = await readLevels(directory, key);
    if (hit !== undefined) return hit;
  } catch {
    // Even a damaged entry that cannot be removed must not fail analysis.
  }

  const levels = await compute();
  try {
    await writeLevels(directory, key, levels);
    await pruneCache(directory, maxBytes);
  } catch {
    // the cache is an optimization only
  }
  return levels;
}
