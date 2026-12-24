#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { clearCache, defaultCacheDirectory } from '../adapters/level-cache.js';
import { runDryRunCli } from './dry-run.js';
import { runDoctor } from './doctor.js';
import { helpText } from '../core/version.js';

declare const __HWVAC_BUILD_VERSION__: string | undefined;

function readVersion(): string {
  if (typeof __HWVAC_BUILD_VERSION__ === 'string') return __HWVAC_BUILD_VERSION__;
  const url = new URL('../../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(url, 'utf8')) as { version: string };
  return pkg.version;
}

const args = process.argv.slice(2);
const version = readVersion();

if (args.length === 1 && (args[0] === '--version' || args[0] === '-v')) {
  console.log(version);
} else if (args.length === 0 || (args.length === 1 && (args[0] === '--help' || args[0] === '-h'))) {
  console.log(helpText(version));
} else if (args[0] === 'doctor') {
  if (args.slice(1).some((arg) => arg === '--help' || arg === '-h')) console.log(helpText(version));
  else process.exitCode = await runDoctor(args.slice(1));
} else if (args.length === 2 && args[0] === 'cache' && args[1] === 'clear') {
  try {
    const removed = await clearCache(defaultCacheDirectory());
    console.log(`Removed ${String(removed)} cache entries.`);
  } catch (error) {
    console.error(`Cannot clear cache: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
} else if (args.includes('--dry-run')) {
  process.exitCode = await runDryRunCli(args, version, {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  });
} else {
  console.error(`Unknown arguments: ${args.join(' ')}\nRun "hwvac --help".`);
  process.exitCode = 2;
}
