import { mkdtemp, readdir, readFile, lstat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLevels } from '../../src/adapters/ffmpeg-audio.js';
import { renderVideo } from '../../src/render/render.js';
import { probeMedia } from '../../src/adapters/ffprobe.js';
import { generateFixtures } from '../helpers/fixtures.js';
import { FFMPEG, FFPROBE, run } from '../helpers/exec.js';

const options = {
  ffmpeg: FFMPEG,
  ffprobe: FFPROBE,
  totalFrames: 120,
  timebase: { num: 30, den: 1 },
};
const kept = [
  { start: 0, end: 30 },
  { start: 90, end: 120 },
];

describe('safe video rendering', () => {
  let directory = '';
  const file = (name: string) => join(directory, name);
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'hwvac 書き出し '));
    await generateFixtures(directory);
  }, 120_000);
  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  const clean = async () => {
    expect((await readdir(directory)).filter((name) => name.startsWith('.hwvac-'))).toEqual([]);
  };

  it('cuts and joins video/audio, preserving dimensions, fps and source bytes', async () => {
    const source = file('tone-bursts.mp4');
    const before = await readFile(source);
    const output = file('日本語 result.mp4');
    const result = await renderVideo(source, output, kept, options);
    expect(result.keptFrames).toBe(60);
    expect(result.allKept).toBe(false);
    const info = await probeMedia(output, FFPROBE);
    expect(info.videos[0]).toMatchObject({
      width: 320,
      height: 180,
      codec: 'h264',
      avgFrameRate: { num: 30, den: 1 },
    });
    expect(info.audios[0]?.codec).toBe('aac');
    expect(info.durationSeconds).toBeCloseTo(2, 1);
    expect(await readFile(source)).toEqual(before);
    await clean();
  });

  it('handles video without audio and re-encodes all-kept input explicitly', async () => {
    const output = file('all-kept.mp4');
    const result = await renderVideo(
      file('no-audio.mp4'),
      output,
      [{ start: 0, end: 120 }],
      options,
    );
    expect(result.allKept).toBe(true);
    expect((await probeMedia(output, FFPROBE)).audios).toEqual([]);
    await clean();
  });

  it('refuses an empty cut, input overwrite and existing output', async () => {
    const source = file('no-audio.mp4');
    const before = await readFile(source);
    await expect(renderVideo(source, file('empty.mp4'), [], options)).rejects.toThrow(
      'No kept intervals',
    );
    await expect(renderVideo(source, source, kept, options)).rejects.toThrow('input');
    const output = file('existing.mp4');
    await writeFile(output, 'keep me');
    await expect(renderVideo(source, output, kept, options)).rejects.toThrow('exists');
    expect(await readFile(output, 'utf8')).toBe('keep me');
    expect(await readFile(source)).toEqual(before);
    expect(await readdir(directory)).not.toContain('empty.mp4');
    await clean();
  });

  it('cleans temporary files after encoder startup failure', async () => {
    const output = file('failed.mp4');
    await expect(
      renderVideo(file('no-audio.mp4'), output, kept, {
        ...options,
        ffmpeg: file('missing-ffmpeg'),
      }),
    ).rejects.toThrow();
    expect(await readdir(directory)).not.toContain('failed.mp4');
    await clean();
  });

  it('refuses VFR, wrong frame counts and missing audio selections', async () => {
    await expect(renderVideo(file('vfr.mp4'), file('vfr-out.mp4'), kept, options)).rejects.toThrow(
      'Variable frame rate',
    );
    await expect(
      renderVideo(file('no-audio.mp4'), file('length.mp4'), kept, { ...options, totalFrames: 119 }),
    ).rejects.toThrow('length');
    await expect(
      renderVideo(file('no-audio.mp4'), file('track.mp4'), kept, { ...options, audioStream: 2 }),
    ).rejects.toThrow('audio stream');
    await clean();
  });

  it('refuses HDR metadata even on 8-bit pixels', async () => {
    const path = file('hdr.mp4');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('no-audio.mp4'),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-x264-params',
      'colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc',
      path,
    ]);
    expect((await probeMedia(path, FFPROBE)).videos[0]?.colorTransfer).toBe('smpte2084');
    await expect(renderVideo(path, file('hdr-out.mp4'), kept, options)).rejects.toThrow('SDR');
    await clean();
  });

  it('publishes exactly one winner when two encoders target the same output', async () => {
    const output = file('raced.mp4');
    const results = await Promise.allSettled([
      renderVideo(file('no-audio.mp4'), output, kept, options),
      renderVideo(file('no-audio.mp4'), output, kept, options),
    ]);
    expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((v) => v.status === 'rejected')).toHaveLength(1);
    expect((await probeMedia(output, FFPROBE)).videos[0]?.codec).toBe('h264');
    await clean();
  });

  it('preserves delayed audio synchronization in the selected interval', async () => {
    const source = file('delayed.mkv');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('tone-bursts.mp4'),
      '-itsoffset',
      '0.5',
      '-i',
      file('tone-bursts.mp4'),
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c',
      'copy',
      source,
    ]);
    const output = file('delayed-out.mp4');
    await renderVideo(source, output, [{ start: 0, end: 30 }], { ...options, fadeSeconds: 0 });
    const audio = (await probeMedia(output, FFPROBE)).audios[0];
    if (audio === undefined) throw new Error('missing output audio');
    const levels = await audioLevels(output, {
      ffmpeg: FFMPEG,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      fps: 30,
    });
    expect(levels.slice(2, 10).every((v) => v < 100)).toBe(true);
    expect(levels.slice(20, 28).every((v) => v > 1000)).toBe(true);
    await clean();
  });

  it('cleans the private output after cancellation during encoding', async () => {
    const source = file('long.mp4');
    await run(FFMPEG, [
      '-v',
      'error',
      '-stream_loop',
      '14',
      '-i',
      file('no-audio.mp4'),
      '-c',
      'copy',
      source,
    ]);
    const output = file('cancelled.mp4');
    const controller = new AbortController();
    let abortAfterWriting = false;
    const timer = setInterval(() => {
      void readdir(directory)
        .then(async (names) => {
          for (const name of names.filter((v) => v.startsWith('.hwvac-'))) {
            try {
              await lstat(join(directory, name, 'output.mp4'));
              abortAfterWriting = true;
              controller.abort();
            } catch {
              /* the encoder has not opened its output yet */
            }
          }
        })
        .catch(() => undefined);
    }, 3);
    try {
      await expect(
        renderVideo(source, output, [{ start: 0, end: 1800 }], {
          ...options,
          totalFrames: 1800,
          signal: controller.signal,
        }),
      ).rejects.toThrow();
      expect(abortAfterWriting).toBe(true);
    } finally {
      clearInterval(timer);
    }
    expect(await readdir(directory)).not.toContain('cancelled.mp4');
    await clean();
  });

  it('preserves NTSC frame rate and non-square pixel aspect ratio', async () => {
    const ntsc = file('ntsc-cut.mp4');
    await renderVideo(file('ntsc-2997.mp4'), ntsc, kept, {
      ...options,
      timebase: { num: 30000, den: 1001 },
    });
    expect((await probeMedia(ntsc, FFPROBE)).videos[0]?.avgFrameRate).toEqual({
      num: 30000,
      den: 1001,
    });
    await renderVideo(file('ntsc-2997.mp4'), file('ntsc-one-frame.mp4'), [{ start: 1, end: 2 }], {
      ...options,
      timebase: { num: 30000, den: 1001 },
    });
    const source = file('anamorphic.mp4');
    await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      file('no-audio.mp4'),
      '-vf',
      'setsar=4/3',
      '-c:v',
      'libx264',
      source,
    ]);
    const output = file('anamorphic-cut.mp4');
    await renderVideo(source, output, kept, options);
    expect((await probeMedia(output, FFPROBE)).videos[0]?.sampleAspectRatio).toBe('4:3');
    await clean();
  });

  it('exports only the explicitly selected audio track', async () => {
    const output = file('selected-track.mp4');
    const result = await renderVideo(file('multi-audio.mkv'), output, [{ start: 0, end: 60 }], {
      ...options,
      totalFrames: 60,
      audioStream: 1,
    });
    expect(result.audioStream).toBe(1);
    const audio = (await probeMedia(output, FFPROBE)).audios;
    expect(audio).toHaveLength(1);
    const first = audio[0];
    if (first === undefined) throw new Error('no audio');
    const levels = await audioLevels(output, {
      ffmpeg: FFMPEG,
      sampleRate: first.sampleRate,
      channels: first.channels,
      fps: 30,
    });
    expect(levels.slice(5, 55).every((v) => v > 1000)).toBe(true);
    await clean();
  });

  it('retains removed intervals as sampled footage and reports the output mapping', async () => {
    const result = await renderVideo(file('no-audio.mp4'), file('fast.mp4'), kept, {
      ...options,
      removedSpeed: 8,
    });
    expect(result.outputFrames).toBe(68);
    expect(result.speedSegments).toEqual([
      { source: { start: 0, end: 30 }, output: { start: 0, end: 30 }, frameStep: 1 },
      { source: { start: 30, end: 90 }, output: { start: 30, end: 38 }, frameStep: 8 },
      { source: { start: 90, end: 120 }, output: { start: 38, end: 68 }, frameStep: 1 },
    ]);
    const allFast = await renderVideo(file('no-audio.mp4'), file('all-fast.mp4'), [], {
      ...options,
      removedSpeed: 8,
    });
    expect(allFast.outputFrames).toBe(15);
    await clean();
  });

  it.each([
    { sound: 'sped up with its pitch', muteRemoved: false },
    { sound: 'muted', muteRemoved: true },
  ])('fast-forwards sound: $sound', async ({ muteRemoved }) => {
    // 500 Hz in the kept parts, a louder 1000 Hz in the 2 seconds between them.
    const source = file(`fast-sound-${String(muteRemoved)}.mkv`);
    const output = file(`fast-sound-${String(muteRemoved)}.mp4`);
    await run(FFMPEG, [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x64:r=30:d=4', '-f', 'lavfi', '-i'],
      "aevalsrc='if(between(t,1,3),0.6*sin(2*PI*1000*t),0.2*sin(2*PI*500*t))':s=48000:d=4",
      ...['-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'pcm_s16le', source],
    ]);
    const result = await renderVideo(source, output, kept, {
      ...options,
      removedSpeed: 4,
      muteRemoved,
    });
    expect(result.outputFrames).toBe(75);
    const raw = file(`fast-sound-${String(muteRemoved)}.raw`);
    await run(FFMPEG, ['-v', 'error', '-i', output, '-f', 's16le', '-ac', '1', raw]);
    const bytes = await readFile(raw);
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / 2));
    // Frequency from sign changes and peak, away from the joins at 1 s and 1.5 s.
    const measure = (from: number, to: number) => {
      const part = samples.slice(from * 48000, to * 48000);
      const changes = part.filter((value, i) => i > 0 && value >= 0 !== (part[i - 1] ?? 0) >= 0);
      const peak = part.reduce((max, value) => Math.max(max, Math.abs(value)), 0) / 32768;
      return { hz: changes.length / 2 / (to - from), peak };
    };
    for (const [from, to] of [
      [0.2, 0.9],
      [1.6, 2.3],
    ] as const) {
      expect(Math.abs(measure(from, to).hz - 500)).toBeLessThan(10);
      expect(measure(from, to).peak).toBeCloseTo(0.2, 1);
    }
    const fast = measure(1.05, 1.45);
    if (muteRemoved) expect(fast.peak).toBeLessThan(0.01);
    else {
      expect(Math.abs(fast.hz - 1000)).toBeLessThan(40);
      expect(fast.peak).toBeGreaterThan(0.4);
    }
  });

  it('samples the expected source frames across both speed transitions', async () => {
    const source = file('numbered.mkv');
    const output = file('numbered-fast.mp4');
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      "nullsrc=s=32x32:r=30:d=4,geq=lum='16+mod(N*31,180)':cb=128:cr=128",
      '-c:v',
      'ffv1',
      source,
    ]);
    await renderVideo(source, output, kept, { ...options, removedSpeed: 8 });
    const stats = await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      output,
      '-vf',
      'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-',
      '-f',
      'null',
      '-',
    ]);
    const luma = [...stats.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((match) =>
      Number(match[1]),
    );
    const frames = [
      ...Array.from({ length: 30 }, (_, i) => i),
      ...Array.from({ length: 8 }, (_, i) => 30 + i * 8),
      ...Array.from({ length: 30 }, (_, i) => 90 + i),
    ];
    expect(luma).toHaveLength(frames.length);
    for (const [index, frame] of frames.entries()) {
      expect(Math.abs((luma[index] ?? NaN) - (16 + ((frame * 31) % 180)))).toBeLessThanOrEqual(2);
    }
  });

  it('rejects invalid hardware bitrate without publishing output', async () => {
    await expect(
      renderVideo(file('no-audio.mp4'), file('bad-rate.mp4'), kept, {
        ...options,
        hardwareEncoding: { encoder: 'h264_nvenc', bitrateKbps: 0 },
      }),
    ).rejects.toThrow('Hardware bitrate');
    expect(await readdir(directory)).not.toContain('bad-rate.mp4');
    await clean();
  });

  it.each([
    ['one frame before the last', 'not(eq(n,118))', 119],
    ['several frames, inside and between cuts', 'not(eq(n,10)+eq(n,60)+eq(n,118))', 117],
  ])('fills missing source frames like an OBS recording: %s', async (_name, select, frames) => {
    const source = file(`gaps-${String(frames)}.mkv`);
    // Numbered brightness, millisecond timestamps, 30 fps with holes in an otherwise exact grid.
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `nullsrc=s=32x32:r=30:d=4,geq=lum='16+mod(N*31,180)':cb=128:cr=128,select='${select}'`,
      '-f',
      'lavfi',
      '-i',
      'sine=d=4',
      '-fps_mode',
      'passthrough',
      '-c:v',
      'ffv1',
      '-c:a',
      'pcm_s16le',
      source,
    ]);
    const output = file(`gaps-${String(frames)}.mp4`);
    const result = await renderVideo(source, output, kept, options);
    expect(result).toMatchObject({ outputFrames: 60, filledFrames: 120 - frames });
    const stats = await run(FFMPEG, [
      '-v',
      'error',
      '-i',
      output,
      '-map',
      '0:v',
      '-vf',
      'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-',
      '-f',
      'null',
      '-',
    ]);
    const luma = [...stats.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((match) =>
      Number(match[1]),
    );
    const missing = (n: number) => n === 118 || (frames === 117 && n === 10);
    const expected = kept
      .flatMap(({ start, end }) => Array.from({ length: end - start }, (_, i) => start + i))
      .map((n) => {
        let shown = n;
        while (missing(shown)) shown--;
        return 16 + ((shown * 31) % 180);
      });
    expect(luma).toHaveLength(60);
    luma.forEach((value, i) => {
      expect(Math.abs(value - (expected[i] ?? NaN))).toBeLessThanOrEqual(2);
    });
    await clean();
  });

  it('renders a filter graph larger than the Windows command line limit', async () => {
    const source = file('many-cuts.mkv');
    const count = 450;
    await run(FFMPEG, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=s=16x16:r=30',
      '-frames:v',
      String(count * 3),
      '-c:v',
      'ffv1',
      source,
    ]);
    const intervals = Array.from({ length: count }, (_, index) => ({
      start: index * 3,
      end: index * 3 + 2,
    }));
    const result = await renderVideo(source, file('many-cuts.mp4'), intervals, {
      ...options,
      totalFrames: count * 3,
    });
    expect(result.keptFrames).toBe(count * 2);
  }, 60000);

  it.each([
    { name: '30 fps, 48 kHz', num: 30, den: 1, sampleRate: 48000 },
    {
      name: '30000/1001 fps, 44.1 kHz, audio starting late, one missing frame',
      num: 30000,
      den: 1001,
      sampleRate: 44100,
      audioDelay: 0.5,
      missingFrame: 1000,
    },
    {
      name: '30000/1001 fps, 44.1 kHz, audio starting early',
      num: 30000,
      den: 1001,
      sampleRate: 44100,
      audioDelay: -0.5,
    },
    {
      // Every kept interval is 2135.47 samples long, so per-interval rounding never cancels out.
      name: '30000/1001 fps, 8 kHz, intervals that all round the same way',
      num: 30000,
      den: 1001,
      sampleRate: 8000,
      count: 200,
      period: 15,
      keptPerPeriod: 8,
    },
    {
      name: '30000/1001 fps, 44.1 kHz, fast-forward between the kept parts',
      num: 30000,
      den: 1001,
      sampleRate: 44100,
      removedSpeed: 8,
    },
  ])(
    'keeps audio and video together over many cuts in an MKV ($name)',
    async ({
      num,
      den,
      sampleRate,
      audioDelay = 0,
      missingFrame = -1,
      count = 140,
      period = 37,
      keptPerPeriod = 26,
      removedSpeed,
    }) => {
      const outputPerPeriod =
        keptPerPeriod +
        (removedSpeed === undefined ? 0 : Math.ceil((period - keptPerPeriod) / removedSpeed));
      const totalFrames = count * period;
      const seconds = (frame: number) => (frame * den) / num;
      // White picture and tone start together in the second-last kept interval, where any drift has
      // piled up. The audio then ends before the last interval, which must be padded with silence.
      const marker = (count - 2) * period + 4;
      const audioEnd = (count - 2) * period + keptPerPeriod;
      const id = `${String(sampleRate)}-${String(audioDelay)}-${String(removedSpeed)}`;
      const source = file(`mkv-sync-${id}.mkv`);
      const output = file(`mkv-sync-${id}.mp4`);
      await run(FFMPEG, [
        '-v',
        'error',
        ...(audioDelay < 0 ? ['-itsoffset', String(-audioDelay)] : []),
        '-f',
        'lavfi',
        '-i',
        `color=black:s=16x16:r=${String(num)}/${String(den)},drawbox=c=white:t=fill:enable='gte(n,${String(marker)})',select='not(eq(n,${String(missingFrame)}))'`,
        ...(audioDelay > 0 ? ['-itsoffset', String(audioDelay)] : []),
        '-f',
        'lavfi',
        '-i',
        `aevalsrc='if(gte(t,${String(seconds(marker) - audioDelay)}),0.5*sin(2*PI*1000*t),0)':s=${String(sampleRate)}:d=${String(seconds(audioEnd) - audioDelay)}`,
        '-frames:v',
        String(missingFrame < 0 ? totalFrames : totalFrames - 1),
        '-fps_mode',
        'passthrough',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'pcm_s16le',
        source,
      ]);
      const intervals = Array.from({ length: count }, (_, index) => ({
        start: index * period,
        end: index * period + keptPerPeriod,
      }));
      const result = await renderVideo(source, output, intervals, {
        ...options,
        timebase: { num, den },
        totalFrames,
        fadeSeconds: 0,
        ...(removedSpeed === undefined ? {} : { removedSpeed }),
      });
      expect(result.outputFrames).toBe(count * outputPerPeriod);
      expect(result.filledFrames).toBe(missingFrame < 0 ? 0 : 1);

      const expectedFrame = (count - 2) * outputPerPeriod + 4;
      const pixels = join(directory, `mkv-sync-${id}.gray`);
      await run(FFMPEG, [
        '-v',
        'error',
        '-i',
        output,
        '-vf',
        'scale=1:1,format=gray',
        '-f',
        'rawvideo',
        pixels,
      ]);
      expect((await readFile(pixels)).findIndex((value) => value > 128)).toBe(expectedFrame);

      const media = await probeMedia(output, FFPROBE);
      const levels = await audioLevels(output, {
        ffmpeg: FFMPEG,
        sampleRate,
        channels: 1,
        fps: 1000,
        offsetSeconds: (media.audios[0]?.startTime ?? NaN) - (media.videos[0]?.startTime ?? NaN),
      });
      const peak = levels.reduce((max, value) => Math.max(max, value), 0);
      const onset = levels.findIndex((value) => value > peak / 2);
      expect(Math.abs(onset - seconds(expectedFrame) * 1000)).toBeLessThanOrEqual(3);
      // Silence fills the last interval; AAC may add up to one block of 1024 samples.
      const missingAudio = seconds(count * outputPerPeriod) * 1000 - levels.length;
      expect(missingAudio).toBeLessThanOrEqual(1);
      expect(missingAudio).toBeGreaterThanOrEqual(-(1024 / sampleRate) * 1000 - 1);
    },
    60000,
  );

  it('honors cancellation before starting work', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      renderVideo(file('no-audio.mp4'), file('aborted.mp4'), kept, {
        ...options,
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(await readdir(directory)).not.toContain('aborted.mp4');
    await clean();
  });
});
