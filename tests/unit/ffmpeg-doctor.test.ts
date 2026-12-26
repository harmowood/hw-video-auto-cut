import { describe, expect, it, vi } from 'vitest';
import { diagnoseTool } from '../../src/adapters/ffmpeg-doctor.js';

const RENDER_FILTERS = [
  'highpass',
  'lowpass',
  'trim',
  'setpts',
  'asetpts',
  'settb',
  'select',
  'split',
  'asplit',
  'apad',
  'afade',
  'astats',
  'atempo',
  'volume',
  'concat',
]
  .map((name) => ` ... ${name} N->N\n`)
  .join('');

const fixtures: Record<string, string> = {
  '-version': 'ffmpeg version n6.1.1 Copyright',
  '-encoders': ' V....D libx264 description\r\n A....D aac description',
  '-filters':
    RENDER_FILTERS +
    ' ... scale V->V\n TSC gblur V->V\n ... format V->V\n ... showinfo V->V\n ... crop V->V\n ... adelay A->A\n ... atrim A->A',
  full: '-fps_mode[:<stream_spec>]  set framerate mode',
};

function probe(outputs: Record<string, string> = fixtures) {
  return vi.fn((_executable: string, args: readonly string[]) =>
    Promise.resolve(outputs[args.at(-1) ?? ''] ?? ''),
  );
}

describe('FFmpeg dependency diagnosis', () => {
  it('accepts a complete minimum-version build and probes the specified path', async () => {
    const capture = probe();
    expect(await diagnoseTool('ffmpeg', '/path with spaces/ffmpeg', capture)).toMatchObject({
      version: 'n6.1.1',
      problems: [],
    });
    expect(capture).toHaveBeenCalledWith('/path with spaces/ffmpeg', ['-version']);
  });

  it.each(['adelay', 'apad', 'lowpass', 'concat'])(
    'requires analysis/rendering filter %s',
    async (filter) => {
      const capture = probe({
        ...fixtures,
        '-filters': (fixtures['-filters'] ?? '').replace(` ${filter} `, ' unused '),
      });
      expect((await diagnoseTool('ffmpeg', 'ffmpeg', capture)).problems).toEqual([
        `Missing filter ${filter}.`,
      ]);
    },
  );

  it('accepts the two-character filter flags of FFmpeg 9.1', async () => {
    const capture = probe({
      ...fixtures,
      '-version': 'ffmpeg version 9.1 Copyright',
      '-filters': (fixtures['-filters'] ?? '').replace(/^ ([T.][S.])[C.] /gm, ' $1 '),
    });
    expect((await diagnoseTool('ffmpeg', 'ffmpeg', capture)).problems).toEqual([]);
  });

  it('reports exact feature names rather than accepting descriptions or lookalikes', async () => {
    const capture = probe({
      ...fixtures,
      '-encoders': ' V....D libx264rgb libx264\n A....D aac_at aac',
      '-filters':
        fixtures['-filters']?.replace(' ... crop V->V', ' ... cropdetect V->V crop') ?? '',
      full: ' -fps_mode_other mode',
    });
    expect((await diagnoseTool('ffmpeg', 'ffmpeg', capture)).problems).toEqual([
      'Missing encoder libx264.',
      'Missing encoder aac.',
      'Missing filter crop.',
      'Missing option -fps_mode.',
    ]);
  });

  it.each(['ffprobe version 6.0.9', 'ffmpeg version 7.1'])(
    'rejects an old or unidentifiable probe banner %s',
    async (banner) => {
      const capture = probe({ '-version': banner });
      expect((await diagnoseTool('ffprobe', 'ffprobe', capture)).problems).toHaveLength(1);
      expect(capture).toHaveBeenCalledTimes(1);
    },
  );

  it('accepts a distribution-suffixed ffprobe release without requiring encoder lists', async () => {
    const capture = probe({ '-version': 'ffprobe version 7.1.5-0+deb13u1' });
    expect((await diagnoseTool('ffprobe', 'ffprobe', capture)).problems).toEqual([]);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it.each(['N-118000-g123', '2025-01-15-git-123-full_build'])(
    'checks capabilities of unnumbered FFmpeg build %s',
    async (version) => {
      const capture = probe({
        ...fixtures,
        '-version': `ffmpeg version ${version}`,
        '-encoders': '',
      });
      expect(await diagnoseTool('ffmpeg', 'ffmpeg7', capture)).toMatchObject({
        warnings: [expect.stringContaining('minimum 6.1')],
        problems: ['Missing encoder libx264.', 'Missing encoder aac.'],
      });
      expect(capture).toHaveBeenCalledWith('ffmpeg7', ['-hide_banner', '-encoders']);
    },
  );

  it('reports a process failure', async () => {
    const capture = () => Promise.reject(new Error('spawn ENOENT'));
    expect((await diagnoseTool('ffmpeg', 'missing', capture)).problems).toEqual([
      'Probe failed: spawn ENOENT',
    ]);
  });
});
