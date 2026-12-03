import { expect, it } from 'vitest';
import { parseDryRunArguments } from '../../src/cli/dry-run.js';
import { parseDryRunConfig } from '../../src/cli/dry-run-config.js';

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
