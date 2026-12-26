import { measureAudioPeaks } from '../adapters/ffmpeg-audio-peaks.js';
import { measureAudioTracks, type AudioTrackLevel } from '../adapters/ffmpeg-audio-tracks.js';
import { probeMedia, type AudioStreamInfo, type MediaInfo } from '../adapters/ffprobe.js';

export interface AudioTrackRequest {
  readonly file: string;
  readonly audioStream?: number;
  /** Unorm16 audio threshold. */
  readonly audioThreshold: number;
  readonly ffmpeg: string;
  readonly ffprobe: string;
}

export interface AudioTrackDependencies {
  readonly signal?: AbortSignal;
  readonly probe?: (file: string, ffprobe: string) => Promise<MediaInfo>;
  readonly measure?: typeof measureAudioTracks;
}

export interface SilenceDependencies {
  readonly measurePeaks?: typeof measureAudioPeaks;
}

/** Just below one 16-bit step (-90.309 dB); anything fainter counts as silence. */
const AUDIBLE_DB = -90.31;

/** A track title for the terminal: one short line without control or direction characters. */
function displayTitle(title: string | undefined): string {
  const text = (title ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  if (text === '') return '';
  const characters = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
  return ` "${characters.length > 40 ? `${characters.slice(0, 40).join('')}...` : text}"`;
}

function decibels(peak: number): string {
  return `${(20 * Math.log10(peak / 65535)).toFixed(1)} dB`;
}

/** Warning lines for a source with several audio tracks; empty when there is nothing to choose. */
export function formatAudioTracks(
  audios: readonly AudioStreamInfo[],
  levels: readonly AudioTrackLevel[] | undefined,
  selected: number | undefined,
): string[] {
  if (audios.length < 2) return [];
  const used = selected ?? 0;
  const allQuiet = levels?.every((level) => level.activeRatio === 0) ?? false;
  // Advice to pick the voice track makes no sense when no track has any sound to pick.
  const advice = allQuiet ? '' : ' Choose the track that holds only the voice with --audio-stream.';
  const lines = [
    `[audio-tracks] ${String(audios.length)} audio tracks found; only track ${String(used)} is used.${advice}`,
  ];
  for (const { index, title } of audios) {
    const level = levels?.find((candidate) => candidate.index === index);
    let detail = '';
    if (level !== undefined) {
      detail =
        level.peak === 0
          ? ': silent'
          : `: peak ${decibels(level.peak)}, above the audio threshold ${(level.activeRatio * 100).toFixed(1)}% of the time`;
      if (level.sameAs !== undefined && level.peak > 0)
        detail += `, same sound as track ${String(level.sameAs)}`;
    }
    lines.push(`  ${index === used ? '*' : ' '} ${String(index)}${displayTitle(title)}${detail}`);
  }
  if (levels === undefined) return lines;
  if (allQuiet) lines.push('[audio-tracks-quiet] No audio track reaches the audio threshold.');
  else if (levels.find((level) => level.index === used)?.activeRatio === 0)
    lines.push(
      `[audio-track-quiet] Track ${String(used)} never reaches the audio threshold, but another track does.`,
    );
  return lines;
}

/**
 * Describe the audio tracks before a long analysis, so a wrong choice is noticed early. This is
 * only advice: when probing or measuring fails, the analysis itself reports the real problem.
 */
export async function describeAudioTracks(
  request: AudioTrackRequest,
  dependencies: AudioTrackDependencies = {},
): Promise<string[]> {
  const { signal, probe = probeMedia, measure = measureAudioTracks } = dependencies;
  let media: MediaInfo;
  try {
    media = await probe(request.file, request.ffprobe);
  } catch {
    signal?.throwIfAborted();
    return [];
  }
  signal?.throwIfAborted();
  const { audios, durationSeconds } = media;
  if (audios.length < 2) return [];
  let levels: AudioTrackLevel[] | undefined;
  try {
    levels = await measure(request.file, audios, {
      ffmpeg: request.ffmpeg,
      threshold: request.audioThreshold,
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    signal?.throwIfAborted();
  }
  return formatAudioTracks(audios, levels, request.audioStream);
}

export interface FastForwardAudio {
  readonly lines: string[];
  /** No track has any sound, so the output needs no audio track. */
  readonly silent: boolean;
}

/**
 * Look at the audio before a fast-forward: a source whose tracks are all silent (OBS writes such
 * tracks) gets no audio track; otherwise say what happens to the sound of the sped-up parts.
 */
export async function inspectFastForwardAudio(
  request: AudioTrackRequest & { readonly muteRemoved?: boolean },
  dependencies: AudioTrackDependencies & SilenceDependencies = {},
): Promise<FastForwardAudio> {
  const { signal, probe = probeMedia, measurePeaks = measureAudioPeaks } = dependencies;
  const { audios } = await probe(request.file, request.ffprobe);
  signal?.throwIfAborted();
  if (audios.length === 0) return { lines: [], silent: true };
  let peaks: number[] | undefined;
  try {
    peaks = await measurePeaks(request.file, audios.length, {
      ffmpeg: request.ffmpeg,
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    // Without a measurement keep the sound; a real problem shows up in the analysis.
    signal?.throwIfAborted();
  }
  if (peaks?.every((peak) => peak < AUDIBLE_DB))
    return {
      lines: [
        `[silent-audio-omitted] All audio tracks (${String(audios.length)}) are silent; the fast-forwarded video has no audio track.`,
      ],
      silent: true,
    };
  return {
    lines: [
      ...(await describeAudioTracks(request, dependencies)),
      request.muteRemoved === true
        ? '[removed-audio] The fast-forwarded parts are muted.'
        : '[removed-audio] The sound of the fast-forwarded parts is sped up too; --removed-audio mute silences it.',
    ],
    silent: false,
  };
}
