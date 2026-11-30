/**
 * Dependency license policy, checked against package-lock.json (see tests/unit/licenses.test.ts).
 *
 * - Runtime dependencies (they end up on users' machines) may only use permissive licenses, and each
 *   one must be listed in THIRD_PARTY_NOTICES.md.
 * - Development dependencies (build and test tools, never shipped) may also use MPL-2.0, a weak
 *   copyleft license that only covers changes to the files themselves.
 * - A missing or unknown license is always a failure. Add an entry to `EXCEPTIONS` with a reason
 *   after reading the license, instead of loosening the lists.
 */
export const PERMISSIVE = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Unlicense',
]);

/** Allowed for development dependencies only. */
export const DEV_ONLY = new Set(['MPL-2.0']);

/** Package name -> why its license is accepted although it is not on the lists. */
export const EXCEPTIONS: Readonly<Record<string, string>> = {};

export interface LockPackage {
  readonly license?: string | { readonly type?: string };
  readonly dev?: boolean;
  readonly devOptional?: boolean;
}

export interface Dependency {
  readonly name: string;
  readonly license: string;
  readonly runtime: boolean;
}

/** Package name from a lockfile path such as `node_modules/a/node_modules/@scope/b`. */
export function packageName(path: string): string {
  const marker = 'node_modules/';
  const index = path.lastIndexOf(marker);
  return index < 0 ? path : path.slice(index + marker.length);
}

/** Every installed package except the project itself. */
export function listDependencies(packages: Readonly<Record<string, LockPackage>>): Dependency[] {
  return Object.entries(packages)
    .filter(([path]) => path !== '')
    .map(([path, info]) => {
      const raw = info.license;
      const license = typeof raw === 'string' ? raw : (raw?.type ?? '');
      return {
        name: packageName(path),
        license: license.trim(),
        runtime: info.dev !== true && info.devOptional !== true,
      };
    });
}

/**
 * Whether an SPDX expression is acceptable: `A OR B` needs one acceptable alternative, `A AND B`
 * needs all of its terms. Parentheses are only used for grouping the whole alternative.
 */
export function isAcceptable(expression: string, allowed: ReadonlySet<string>): boolean {
  const text = expression.trim();
  if (text === '') return false;
  return text.split(/\s+OR\s+/).some((alternative) =>
    alternative
      .replace(/[()]/g, ' ')
      .split(/\s+AND\s+/)
      .map((term) => term.trim())
      .every((term) => term !== '' && allowed.has(term)),
  );
}

export interface Violation {
  readonly name: string;
  readonly license: string;
  readonly problem: string;
}

export function checkLicenses(
  dependencies: readonly Dependency[],
  notices: string,
  exceptions: Readonly<Record<string, string>> = EXCEPTIONS,
): Violation[] {
  const violations: Violation[] = [];
  for (const dep of dependencies) {
    if (exceptions[dep.name] !== undefined) continue;
    const allowed = dep.runtime ? PERMISSIVE : new Set([...PERMISSIVE, ...DEV_ONLY]);
    if (dep.license === '') {
      violations.push({ ...dep, problem: 'no license is declared' });
    } else if (!isAcceptable(dep.license, allowed)) {
      violations.push({
        ...dep,
        problem: dep.runtime
          ? 'license is not on the permissive list for runtime dependencies'
          : 'license is not on the list for development dependencies',
      });
    }
    if (dep.runtime && !notices.includes(dep.name)) {
      violations.push({
        ...dep,
        problem: 'runtime dependency is not listed in THIRD_PARTY_NOTICES.md',
      });
    }
  }
  return violations;
}

export function describe(violations: readonly Violation[]): string {
  return violations
    .map((v) => `${v.name} (${v.license === '' ? 'no license' : v.license}): ${v.problem}`)
    .join('\n');
}
