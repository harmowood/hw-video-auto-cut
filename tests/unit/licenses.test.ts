import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe as suite, expect, it } from 'vitest';
import {
  checkLicenses,
  describe as describeViolations,
  isAcceptable,
  listDependencies,
  packageName,
  PERMISSIVE,
  type Dependency,
  type LockPackage,
} from '../helpers/licenses.js';

const root = join(import.meta.dirname, '..', '..');

suite('isAcceptable', () => {
  it('accepts a listed license and rejects an unlisted or empty one', () => {
    expect(isAcceptable('MIT', PERMISSIVE)).toBe(true);
    expect(isAcceptable('GPL-3.0-only', PERMISSIVE)).toBe(false);
    expect(isAcceptable('', PERMISSIVE)).toBe(false);
  });
  it('needs one alternative of an OR and every term of an AND', () => {
    expect(isAcceptable('(MIT OR GPL-3.0-only)', PERMISSIVE)).toBe(true);
    expect(isAcceptable('(GPL-3.0-only OR AGPL-3.0-only)', PERMISSIVE)).toBe(false);
    expect(isAcceptable('(MIT AND Apache-2.0)', PERMISSIVE)).toBe(true);
    expect(isAcceptable('(MIT AND GPL-3.0-only)', PERMISSIVE)).toBe(false);
    expect(isAcceptable('(MIT AND GPL-3.0-only) OR ISC', PERMISSIVE)).toBe(true);
  });
});

suite('packageName and listDependencies', () => {
  it('takes the name after the last node_modules segment', () => {
    expect(packageName('node_modules/foo')).toBe('foo');
    expect(packageName('node_modules/a/node_modules/@scope/b')).toBe('@scope/b');
  });
  it('marks packages that are only needed for development', () => {
    const packages: Record<string, LockPackage> = {
      '': { license: 'MIT' },
      'node_modules/run': { license: 'MIT' },
      'node_modules/tool': { license: 'MIT', dev: true },
      'node_modules/opt': { license: { type: 'ISC' }, devOptional: true },
    };
    expect(listDependencies(packages)).toEqual([
      { name: 'run', license: 'MIT', runtime: true },
      { name: 'tool', license: 'MIT', runtime: false },
      { name: 'opt', license: 'ISC', runtime: false },
    ]);
  });
});

suite('checkLicenses', () => {
  const dep = (name: string, license: string, runtime: boolean): Dependency => ({
    name,
    license,
    runtime,
  });

  it('passes permissive licenses', () => {
    expect(checkLicenses([dep('a', 'MIT', false)], '')).toEqual([]);
    expect(checkLicenses([dep('a', 'MIT', true)], 'a')).toEqual([]);
  });
  it('allows MPL-2.0 for development tools only', () => {
    expect(checkLicenses([dep('a', 'MPL-2.0', false)], '')).toEqual([]);
    expect(checkLicenses([dep('a', 'MPL-2.0', true)], 'a')).toHaveLength(1);
  });
  it('rejects copyleft and missing licenses everywhere', () => {
    expect(checkLicenses([dep('a', 'GPL-3.0-only', false)], '')).toHaveLength(1);
    expect(checkLicenses([dep('a', '', false)], '')).toHaveLength(1);
  });
  it('requires runtime dependencies to be named in THIRD_PARTY_NOTICES.md', () => {
    const violations = checkLicenses([dep('left-pad', 'MIT', true)], 'nothing here');
    expect(describeViolations(violations)).toContain('left-pad');
    expect(violations[0]?.problem).toContain('THIRD_PARTY_NOTICES.md');
  });
  it('honors an exception with a reason', () => {
    expect(
      checkLicenses([dep('odd', 'GPL-3.0-only', false)], '', { odd: 'reviewed on 2026-11-30' }),
    ).toEqual([]);
  });
});

suite('this repository', () => {
  it('uses only acceptable licenses, and lists every runtime dependency in the notices', () => {
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, LockPackage>;
    };
    const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    const dependencies = listDependencies(lock.packages);
    expect(dependencies.length).toBeGreaterThan(0);
    expect(describeViolations(checkLicenses(dependencies, notices))).toBe('');
  });
});
