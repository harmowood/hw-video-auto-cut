import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { motionLevels } from '../../src/adapters/ffmpeg-video.js';
import { parseThreshold } from '../../src/core/units.js';
import { FIXTURE_FFMPEG, FFMPEG, run } from '../helpers/exec.js';

it('measures pointer, caret and selection flicker against a broad screen change', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hwvac flicker '));
  try {
    const path = join(directory, 'flicker.mkv');
    const filters = [
      "drawbox=x=20:y=20:w=6:h=6:color=white:t=fill:enable='between(t,0.25,0.49)'",
      "drawbox=x=40:y=20:w=6:h=6:color=white:t=fill:enable='between(t,0.50,0.74)'",
      "drawbox=x=60:y=60:w=2:h=14:color=white:t=fill:enable='between(t,1.25,1.74)'",
      ...[100, 108, 116, 124, 132, 140].map(
        (x) =>
          `drawbox=x=${String(x)}:y=90:w=3:h=2:color=white:t=fill:enable='between(t,2.25,2.74)'`,
      ),
      "drawbox=x=20:y=20:w=240:h=120:color=white:t=fill:enable='gte(t,3.5)'",
    ];
    await run(FIXTURE_FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=black:s=320x180:r=30:d=4',
      '-vf',
      filters.join(','),
      '-c:v',
      'ffv1',
      path,
    ]);
    const levels = await motionLevels(path, { ffmpeg: FFMPEG, fps: 30, width: 320, blur: 0 });
    const threshold = parseThreshold('2%');
    expect(levels).toHaveLength(120);
    for (const start of [0, 30, 60]) {
      const window = levels.slice(start, start + 30);
      expect(window.some((level) => level > 0)).toBe(true);
      expect(window.every((level) => level < threshold)).toBe(true);
    }
    expect(levels.slice(90).some((level) => level >= threshold)).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
