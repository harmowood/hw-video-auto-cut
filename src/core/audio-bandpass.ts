export interface AudioBandpassOptions {
  readonly highpassHz?: number;
  readonly lowpassHz?: number;
}

/** Optional two-pole FFmpeg analysis filters; no filters means the compatibility path. */
export function audioAnalysisFilters(options: AudioBandpassOptions, sampleRate: number): string[] {
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0)
    throw new Error('Invalid audio sample rate');
  for (const cutoff of [options.highpassHz, options.lowpassHz]) {
    if (
      cutoff !== undefined &&
      (!Number.isFinite(cutoff) || cutoff <= 0 || cutoff >= sampleRate / 2)
    )
      throw new Error('Audio cutoff must be positive and below the source Nyquist frequency');
  }
  if (
    options.highpassHz !== undefined &&
    options.lowpassHz !== undefined &&
    options.highpassHz >= options.lowpassHz
  )
    throw new Error('Audio highpass cutoff must be below lowpass cutoff');
  const filters: string[] = [];
  if (options.highpassHz !== undefined)
    filters.push(`highpass=f=${String(options.highpassHz)}:p=2`);
  if (options.lowpassHz !== undefined) filters.push(`lowpass=f=${String(options.lowpassHz)}:p=2`);
  return filters;
}
