import { lstat, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface DiscoveryOptions {
  readonly recursive?: boolean;
  /** Relative paths resolve against the current working directory, like CLI arguments. */
  readonly outputDirectory?: string;
}

export interface InputJob {
  readonly input: string;
  readonly output: string;
}

export interface DiscoveryFailure {
  readonly path: string;
  readonly code:
    'input' | 'unsupported' | 'discovery' | 'duplicate-input' | 'collision' | 'unsafe-output';
  readonly message: string;
  readonly existingOutput?: string;
}

export interface DiscoveryResult {
  readonly jobs: InputJob[];
  readonly failures: DiscoveryFailure[];
}

const EXTENSIONS = new Set(['.mp4', '.mkv', '.mov', '.webm']);
const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** Resolve existing ancestors too, so a future output below a symlink cannot disguise its location. */
async function canonicalFuturePath(path: string): Promise<string> {
  try {
    await lstat(path);
  } catch (error) {
    if (!missing(error)) throw error;
    const parent = dirname(path);
    if (parent === path) throw error;
    return join(await canonicalFuturePath(parent), basename(path));
  }
  return realpath(path);
}

function inside(path: string, root: string): boolean {
  const part = relative(root, path);
  return part === '' || (!isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`));
}

function generated(name: string): boolean {
  return /\.cut\.mp4$/i.test(name) || /^\.hwvac-/i.test(name) || /\.tmp(?:\.|$)/i.test(name);
}

/**
 * Discover and preflight a single input argument without writing anything. Extensions only select
 * candidates: ffprobe stream validation still belongs to the processing pipeline. All contenders
 * for an output are rejected, so ordering never decides which source wins a collision.
 */
export async function discoverInputs(
  input: string,
  options: DiscoveryOptions = {},
): Promise<DiscoveryResult> {
  const jobs: InputJob[] = [];
  const failures: DiscoveryFailure[] = [];
  const fail = (
    path: string,
    code: DiscoveryFailure['code'],
    error: unknown,
    existingOutput?: string,
  ): void => {
    failures.push({
      path,
      code,
      message: message(error),
      ...(existingOutput === undefined ? {} : { existingOutput }),
    });
  };
  const argument = resolve(input);
  let root: string;
  let directory: boolean;
  try {
    const info = await lstat(argument);
    if (info.isSymbolicLink()) throw new Error('Symbolic-link inputs are not followed');
    if (!info.isFile() && !info.isDirectory())
      throw new Error('Input must be a regular file or directory');
    root = await realpath(argument);
    directory = info.isDirectory();
  } catch (error) {
    fail(argument, 'input', error);
    return { jobs, failures };
  }
  const sourceRoot = directory ? root : dirname(root);
  let outputRoot: string;
  try {
    outputRoot = await canonicalFuturePath(
      resolve(options.outputDirectory ?? join(sourceRoot, 'auto-cut')),
    );
    try {
      if (!(await lstat(outputRoot)).isDirectory())
        throw new Error('Output path is not a directory');
    } catch (error) {
      if (!missing(error)) throw error;
    }
    // An output ancestor would exclude the entire input tree (or place output among sources).
    if (directory && inside(sourceRoot, outputRoot))
      throw new Error('Output directory must not equal or contain the input directory');
  } catch (error) {
    fail(argument, 'unsafe-output', error);
    return { jobs, failures };
  }

  const candidates: InputJob[] = [];
  const identities = new Set<string>();
  const accept = async (path: string): Promise<void> => {
    if (generated(basename(path))) {
      if (!directory) fail(path, 'unsupported', 'Generated or temporary files are excluded');
      return;
    }
    if (!EXTENSIONS.has(extname(path).toLowerCase())) {
      if (!directory) fail(path, 'unsupported', 'Supported extensions: MP4, MKV, MOV, WebM');
      return;
    }
    try {
      const info = await lstat(path, { bigint: true });
      if (!info.isFile()) return;
      const identity = `${String(info.dev)}:${String(info.ino)}`;
      if (identities.has(identity)) {
        fail(path, 'duplicate-input', 'Input refers to an already discovered file');
        return;
      }
      identities.add(identity);
      const rel = relative(sourceRoot, path);
      const output = join(outputRoot, dirname(rel), `${basename(path, extname(path))}.cut.mp4`);
      try {
        await lstat(output);
        fail(path, 'collision', `Output already exists: ${output}`, output);
        return;
      } catch (error) {
        if (!missing(error)) throw error;
      }
      const actualOutput = await canonicalFuturePath(output);
      if (!inside(actualOutput, outputRoot) || actualOutput === path) {
        fail(path, 'unsafe-output', 'Output resolves outside its directory or onto the input');
        return;
      }
      candidates.push({ input: path, output: actualOutput });
    } catch (error) {
      fail(path, 'discovery', error);
    }
  };
  const walk = async (path: string): Promise<void> => {
    try {
      const entries = (await readdir(path, { withFileTypes: true })).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const child = join(path, entry.name);
        if (inside(child, outputRoot)) continue;
        if (entry.isDirectory()) {
          if (
            options.recursive &&
            entry.name.toLowerCase() !== 'auto-cut' &&
            !generated(entry.name)
          )
            await walk(child);
        } else if (entry.isFile()) await accept(child);
      }
    } catch (error) {
      fail(path, 'discovery', error);
    }
  };
  if (directory) await walk(root);
  else await accept(root);

  // Conservative case-folding avoids plans that collide when moved to Windows/macOS.
  const owners = new Map<string, number>();
  for (const job of candidates) {
    const key = job.output.toLowerCase();
    owners.set(key, (owners.get(key) ?? 0) + 1);
  }
  for (const job of candidates) {
    if ((owners.get(job.output.toLowerCase()) ?? 0) > 1) {
      fail(job.input, 'collision', `Multiple inputs map to ${job.output}`);
      continue;
    }
    try {
      await lstat(job.output);
      fail(job.input, 'collision', `Output already exists: ${job.output}`, job.output);
    } catch (error) {
      if (missing(error)) jobs.push(job);
      else fail(job.input, 'discovery', error);
    }
  }
  return { jobs, failures };
}
