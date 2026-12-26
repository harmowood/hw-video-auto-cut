import type { Report, TimeRange } from './report.js';
import { framesToSeconds } from './report.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface BoundaryImage {
  readonly frame: number;
  readonly jpeg: Buffer;
}

/** Select up to six distinct, evenly spaced cut boundaries in timeline order. */
export function thumbnailFrames(report: Report): number[] {
  const boundaries = report.kept.flatMap(({ start_frame, end_frame }) => [start_frame, end_frame]);
  const frames = [...new Set(boundaries)].filter(
    (frame) => frame > 0 && frame < report.input.frames,
  );
  if (frames.length <= 6) return frames;
  return frames.filter((_, index) =>
    Array.from({ length: 6 }, (_, slot) => Math.round((slot * (frames.length - 1)) / 5)).includes(
      index,
    ),
  );
}

/** Generate a self-contained static document from a native report and optional JPEG thumbnails. */
export function reportToHtml(report: Report, images: readonly BoundaryImage[] = []): string {
  const rows = [
    ...report.kept.map((range) => ({ range, kept: true })),
    ...report.removed.map((range) => ({ range, kept: false })),
  ].sort((a, b) => a.range.start_frame - b.range.start_frame);
  const speed = report.removed_speed;
  const other = speed === undefined ? 'Removed' : `Fast-forward ${String(speed)}x`;
  const state = (kept: boolean) => (kept ? 'Kept' : other);
  const times = (range: TimeRange) =>
    `${range.start_seconds.toFixed(3)}–${range.end_seconds.toFixed(3)} s`;
  const bar = rows
    .map(
      ({ range, kept }) =>
        `<span class="${kept ? 'kept' : 'removed'}" style="flex:${String(range.end_frame - range.start_frame)}" title="${state(kept)} ${times(range)}"></span>`,
    )
    .join('');
  const table = rows
    .map(
      ({ range, kept }) =>
        `<tr><td>${state(kept)}</td><td>${times(range)}</td><td>${String(range.start_frame)}–${String(range.end_frame)}</td></tr>`,
    )
    .join('');
  const warnings = report.warnings
    .map(({ code, message }) => `<li>[${escapeHtml(code)}] ${escapeHtml(message)}</li>`)
    .join('');
  const thumbnails = images
    .map(({ frame, jpeg }) => {
      const second = framesToSeconds(frame, report.timebase).toFixed(3);
      return `<figure><img width="240" src="data:image/jpeg;base64,${jpeg.toString('base64')}" alt="Source preview near ${second} seconds"><figcaption>${second} s</figcaption></figure>`;
    })
    .join('');
  const removedPercent =
    report.input.frames === 0 ? 0 : (100 * report.summary.removed_frames) / report.input.frames;
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>hwvac cut preview</title>
<style>
body{margin:0 auto;max-width:65rem;padding:2rem;font:1rem/1.5 system-ui,sans-serif;color:#162330;background:#fff}
h1,h2{line-height:1.15}p{overflow-wrap:anywhere}.timeline{display:flex;height:2rem;border-radius:.4rem;overflow:hidden;background:#eef1f5}
.kept{background:#06736b}.removed{background:#a83729}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:.45rem;border-bottom:1px solid #ccd4dc}
.gallery{display:flex;flex-wrap:wrap;gap:1rem}figure{margin:0}img{display:block;max-width:100%;height:auto}
</style>
<main><h1>Cut preview</h1><p>${escapeHtml(report.input.path)}</p>
<p>Mode: ${escapeHtml(report.mode.requested)} → ${escapeHtml(report.mode.used)} · ${removedPercent.toFixed(1)}% ${speed === undefined ? 'removed' : `at ${String(speed)}x speed · output ${(report.summary.output_seconds ?? 0).toFixed(3)} s`}</p>
<h2>Source timeline</h2><p>Teal: kept · Red: ${other.toLowerCase()}</p><div class="timeline" aria-hidden="true">${bar}</div>
${warnings === '' ? '' : `<h2>Warnings</h2><ul>${warnings}</ul>`}
${thumbnails === '' ? '' : `<h2>Cut boundary previews</h2><div class="gallery">${thumbnails}</div>`}
<h2>Intervals</h2><table><thead><tr><th>Decision</th><th>Source time</th><th>Source frames [start, end)</th></tr></thead><tbody>${table}</tbody></table>
</main></html>\n`;
}
