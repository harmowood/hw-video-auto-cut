#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { helpText } from '../core/version.js';

function readVersion(): string {
  const url = new URL('../../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(url, 'utf8')) as { version: string };
  return pkg.version;
}

const args = process.argv.slice(2);
const version = readVersion();

if (args.includes('--version') || args.includes('-v')) {
  console.log(version);
} else if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(helpText(version));
} else {
  console.error(`Unknown arguments: ${args.join(' ')}\nRun "hwvac --help".`);
  process.exitCode = 2;
}
