import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), 'hwvac-sea-'));
try {
  const help = execFileSync(process.execPath, ['--help'], { encoding: 'utf8' });
  if (!help.includes('--build-sea=')) throw new Error('Use Node.js 26 with --build-sea support');
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
    version: string;
  };
  const main = join(temporary, 'hwvac.mjs');
  await build({
    entryPoints: [join(root, 'src/cli/index.ts')],
    outfile: main,
    bundle: true,
    platform: 'node',
    target: 'node26',
    format: 'esm',
    define: { __HWVAC_BUILD_VERSION__: JSON.stringify(manifest.version) },
  });
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const destination = join(root, 'tmp', 'standalone');
  const output = join(destination, `hwvac-${process.platform}-${process.arch}${suffix}`);
  await mkdir(destination, { recursive: true });
  const config = join(temporary, 'sea.json');
  await writeFile(
    config,
    JSON.stringify({ main, mainFormat: 'module', output, disableExperimentalSEAWarning: true }),
  );
  execFileSync(process.execPath, [`--build-sea=${config}`], { cwd: temporary, stdio: 'inherit' });
  const version = execFileSync(output, ['--version'], { cwd: temporary, encoding: 'utf8' }).trim();
  if (version !== manifest.version) throw new Error(`Unexpected standalone version: ${version}`);
  console.log(output);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
