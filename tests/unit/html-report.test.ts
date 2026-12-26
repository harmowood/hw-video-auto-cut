import { expect, it } from 'vitest';
import { buildReport } from '../../src/report/report.js';
import { reportToHtml, thumbnailFrames } from '../../src/report/html.js';

const report = buildReport({
  tool: { name: 'hwvac', version: '1' },
  path: '<script>alert(1)</script>.mp4',
  totalFrames: 30,
  timebase: { num: 30, den: 1 },
  mode: { requested: 'auto', used: 'motion' },
  settings: {},
  kept: Array.from({ length: 10 }, (_, i) => ({ start: i * 3, end: i * 3 + 2 })),
  warnings: [{ code: 'test', message: '<img src=x>' }],
});

it('escapes filename and diagnostics and includes an offline preview', () => {
  const html = reportToHtml(report, [{ frame: 2, jpeg: Buffer.from([255, 216, 255]) }]);
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  expect(html).toContain('[test] &lt;img src=x&gt;');
  expect(html).not.toContain('<script>');
  expect(html).toContain('data:image/jpeg;base64,/9j/');
  expect(html).toContain('33.3% removed');
  expect(html).toContain('class="removed" style="flex:1"');
});

it('samples at most six unique interior transitions including the outermost cuts', () => {
  const frames = thumbnailFrames(report);
  expect(frames).toHaveLength(6);
  expect(new Set(frames).size).toBe(6);
  expect(frames[0]).toBe(2);
  expect(frames.at(-1)).toBe(29);
});

it('shows fast-forwarded parts as such', () => {
  const html = reportToHtml(
    buildReport({
      tool: { name: 'hwvac', version: '1' },
      path: 'a.mp4',
      totalFrames: 60,
      timebase: { num: 30, den: 1 },
      mode: { requested: 'motion', used: 'motion' },
      settings: {},
      kept: [{ start: 0, end: 20 }],
      removedSpeed: 4,
    }),
  );
  expect(html).toContain('66.7% at 4x speed · output 1.000 s');
  expect(html).toContain('<td>Fast-forward 4x</td>');
  expect(html).not.toContain('Removed');
});
