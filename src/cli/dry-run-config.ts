import { readFile } from 'node:fs/promises';

const settingNames = [
  'mode',
  'motion-threshold',
  'audio-threshold',
  'margin-before',
  'margin-after',
  'min-cut',
  'min-clip',
  'audio-stream',
  'audio-highpass',
  'audio-lowpass',
  'region',
  'width',
  'blur',
] as const;
export type DryRunDefaults = Partial<Record<(typeof settingNames)[number], string>>;

const profiles = new Map<string, string>([
  ['live2d', 'motion'],
  ['commentary', 'combined'],
  ['game', 'combined'],
  ['talk', 'audio'],
]);

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseDryRunConfig(value: unknown): DryRunDefaults {
  if (!object(value) || value['schemaVersion'] !== 1)
    throw new Error('Dry-run config requires schemaVersion 1');
  for (const key of Object.keys(value)) {
    if (key !== 'schemaVersion' && !settingNames.some((name) => name === key))
      throw new Error(`Unknown dry-run config setting: ${key}`);
  }
  const settings: DryRunDefaults = {};
  for (const key of settingNames) {
    if (!Object.hasOwn(value, key)) continue;
    const entry = value[key];
    if (typeof entry !== 'string') throw new Error(`Config setting ${key} must be a string`);
    settings[key] = entry;
  }
  return settings;
}

export function dryRunDefaults(profile?: string, config: DryRunDefaults = {}): DryRunDefaults {
  if (profile === undefined) return config;
  const mode = profiles.get(profile);
  if (mode === undefined) throw new Error(`Unknown dry-run profile: ${profile}`);
  return { mode, ...config };
}

export async function readDryRunConfig(path: string): Promise<DryRunDefaults> {
  const content: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/u, ''));
  return parseDryRunConfig(content);
}
