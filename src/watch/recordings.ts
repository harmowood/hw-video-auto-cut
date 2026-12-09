import { lstat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { discoverInputs, type DiscoveryOptions, type InputJob } from '../input/discover.js';

export interface RecordingQueueOptions extends DiscoveryOptions {
  readonly scanIntervalMs?: number;
  /** Confirm that the recorder has completed this exact source, e.g. from a recorder event. */
  readonly isComplete: (path: string) => Promise<boolean>;
  readonly process: (job: InputJob, signal?: AbortSignal) => Promise<void>;
  /** Reports a pre-existing output once while the collision persists. */
  readonly onExistingOutput?: (path: string, output: string) => void;
  readonly onFailure: (path: string, reason: unknown) => void;
  readonly signal?: AbortSignal;
}

async function fingerprint(path: string): Promise<string | undefined> {
  try {
    const info = await lstat(path, { bigint: true });
    if (!info.isFile() || info.size === 0n) return undefined;
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Poll one recording directory and run completed jobs sequentially. */
export async function watchRecordings(
  directory: string,
  options: RecordingQueueOptions,
): Promise<void> {
  const { signal, isComplete, onFailure, scanIntervalMs = 2000 } = options;
  if (!Number.isSafeInteger(scanIntervalMs) || scanIntervalMs < 1 || scanIntervalMs > 2147483647)
    throw new Error('Invalid recording scan interval');
  if (!(await lstat(directory)).isDirectory())
    throw new Error('Recording input must be a directory');
  let previous = new Map<string, string>();
  let previousFailures = new Set<string>();
  const attempted = new Map<string, string>();
  const published = new Map<string, { source: string; output: string; version: string }>();
  while (!signal?.aborted) {
    const snapshot = new Map<string, string>();
    const discovery = await discoverInputs(directory, options);
    const failures = new Set<string>();
    const retained = new Set<string>();
    for (const failure of discovery.failures) {
      const own = published.get(failure.path);
      if (own && own.output === failure.existingOutput) {
        try {
          if (
            (await fingerprint(failure.path)) === own.source &&
            (await fingerprint(own.output)) === own.version
          ) {
            retained.add(failure.path);
            continue;
          }
        } catch (error) {
          onFailure(failure.path, error);
        }
      }
      const key = JSON.stringify([failure.path, failure.code, failure.message]);
      if (!previousFailures.has(key)) {
        if (failure.existingOutput === undefined) onFailure(failure.path, failure.message);
        else options.onExistingOutput?.(failure.path, failure.existingOutput);
      }
      failures.add(key);
    }
    for (const path of published.keys()) {
      if (!retained.has(path)) published.delete(path);
    }
    for (const job of discovery.jobs) {
      if (signal?.aborted) return;
      let version: string | undefined;
      try {
        version = await fingerprint(job.input);
        if (version === undefined) continue;
        snapshot.set(job.input, version);
        if (previous.get(job.input) !== version || attempted.get(job.input) === version) continue;
        if (!(await isComplete(job.input)) || (await fingerprint(job.input)) !== version) continue;
        if (signal?.aborted) return;
        attempted.set(job.input, version);
        await options.process(job, signal);
        const outputVersion = await fingerprint(job.output);
        if (outputVersion !== undefined)
          published.set(job.input, { source: version, output: job.output, version: outputVersion });
      } catch (error) {
        if (signal?.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        const key = JSON.stringify([job.input, version, message]);
        if (!previousFailures.has(key)) onFailure(job.input, error);
        failures.add(key);
      }
    }
    previous = snapshot;
    previousFailures = failures;
    for (const path of attempted.keys()) {
      if (!snapshot.has(path)) attempted.delete(path);
    }
    try {
      await delay(scanIntervalMs, undefined, { signal });
    } catch (error) {
      if (!signal?.aborted) throw error;
    }
  }
}
