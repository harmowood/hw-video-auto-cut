import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { parseDryRunArguments, runDryRunCli } from '../../src/cli/dry-run.js';
import { parseDryRunConfig, readDryRunConfig } from '../../src/cli/dry-run-config.js';

const args = ['video.mp4', '--dry-run', '--profile', 'talk'];
const thresholds = { 'motion-threshold': '0.02', 'audio-threshold': '0.04' };

it('resolves explicit flags over config, config over profile, and keeps profile mode otherwise', () => {
  expect(parseDryRunArguments(args, thresholds).mode).toBe('audio');
  const config = parseDryRunConfig({ schemaVersion: 1, ...thresholds, mode: 'combined' });
  expect(parseDryRunArguments(args, config).mode).toBe('combined');
  expect(parseDryRunArguments([...args, '--mode', 'motion'], config).mode).toBe('motion');
});

it('rejects invalid schemas, arbitrary options, and unknown profiles', () => {
  expect(() => parseDryRunConfig({ schemaVersion: 2 })).toThrow('schemaVersion');
  expect(() => parseDryRunConfig({ schemaVersion: 1, ffmpeg: '/bin/program' })).toThrow('Unknown');
  expect(() => parseDryRunConfig({ schemaVersion: 1, width: 400 })).toThrow('string');
  expect(() =>
    parseDryRunArguments(['video.mp4', '--dry-run', '--profile', 'other'], thresholds),
  ).toThrow('Unknown');
});

it('reports malformed config files as usage errors without analyzing or writing stdout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hwvac-config-'));
  try {
    const config = join(directory, 'config.json');
    await writeFile(config, '{');
    const io = { stdout: vi.fn(), stderr: vi.fn() };
    const analyze = vi.fn();
    expect(await runDryRunCli([...args, '--config', config], '1', io, analyze)).toBe(2);
    expect(io.stdout).not.toHaveBeenCalled();
    expect(io.stderr).toHaveBeenCalledOnce();
    expect(analyze).not.toHaveBeenCalled();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it('reads UTF-8 config files with a BOM', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hwvac-config-'));
  try {
    const config = join(directory, 'config.json');
    await writeFile(config, '﻿' + JSON.stringify({ schemaVersion: 1, ...thresholds }));
    expect(await readDryRunConfig(config)).toEqual(thresholds);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
