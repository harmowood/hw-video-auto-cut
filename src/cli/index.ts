#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { runDoctor } from './doctor.js';
import { helpText } from '../core/version.js';

function readVersion(): string {
  const url = new URL('../../package.json', import.meta.url);
  const pkg = JSON.parse(readFileSync(url, 'utf8')) as { version: string };
  return pkg.version;
}

const args = process.argv.slice(2);
const version = readVersion();

if (args[0] === 'doctor' && !args.slice(1).includes('--help') && !args.slice(1).includes('-h')) {
  process.exitCode = await runDoctor(args.slice(1));
} else if (args.includes('--version') || args.includes('-v')) {
  console.log(version);
} else if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log(helpText(version));
} else {
  console.error(`Unknown arguments: ${args.join(' ')}\nRun "hwvac --help".`);
  process.exitCode = 2;
}
