import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Keeps THIRD_PARTY_NOTICES.md and the source files in step: every file that says it is derived from
 * Auto-Editor must be listed in the notices, and every TypeScript file listed there as ported or
 * re-implemented must carry the provenance header.
 */
const root = join(import.meta.dirname, '..', '..');
const HEADER = '// Derived from Auto-Editor ';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
  });
}

const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
const files = sourceFiles(join(root, 'src')).map((path) => ({
  path: relative(root, path).split(sep).join('/'),
  text: readFileSync(path, 'utf8'),
}));

describe('third-party provenance', () => {
  it('lists every derived file in THIRD_PARTY_NOTICES.md', () => {
    const derived = files.filter((f) => f.text.startsWith(HEADER));
    expect(derived.length).toBeGreaterThan(0);
    for (const file of derived) expect(notices, file.path).toContain(`\`${file.path}\``);
  });

  it('puts the provenance header on every TypeScript file named in THIRD_PARTY_NOTICES.md', () => {
    const named = [...notices.matchAll(/`(src\/[\w/.-]+\.ts)`/g)].map((m) => m[1] ?? '');
    expect(named.length).toBeGreaterThan(0);
    for (const path of new Set(named)) {
      const file = files.find((f) => f.path === path);
      expect(file, `${path} is named in THIRD_PARTY_NOTICES.md but does not exist`).toBeDefined();
      expect(file?.text.startsWith(HEADER), `${path} lacks the provenance header`).toBe(true);
    }
  });

  it('records the pinned upstream commit in every header', () => {
    for (const file of files.filter((f) => f.text.startsWith(HEADER))) {
      expect(file.text, file.path).toContain('5a4a5ee992eb45afaebbdc798ef7cfebd180c33f');
    }
  });
});
