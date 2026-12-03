import { describe, expect, it } from 'vitest';
import { audioAnalysisFilters } from '../../src/core/audio-bandpass.js';

describe('optional audio analysis filters', () => {
  it('emits no filters by default', () => {
    expect(audioAnalysisFilters({}, 48000)).toEqual([]);
  });

  it('builds deterministic two-pole highpass then lowpass', () => {
    expect(audioAnalysisFilters({ highpassHz: 100.5, lowpassHz: 3000 }, 48000)).toEqual([
      'highpass=f=100.5:p=2',
      'lowpass=f=3000:p=2',
    ]);
    expect(audioAnalysisFilters({ lowpassHz: 3000 }, 48000)).toEqual(['lowpass=f=3000:p=2']);
  });

  it.each([0, -1, NaN, Infinity, 24000, 50000])('rejects invalid cutoff %s', (cutoff) => {
    expect(() => audioAnalysisFilters({ highpassHz: cutoff }, 48000)).toThrow();
    expect(() => audioAnalysisFilters({ lowpassHz: cutoff }, 48000)).toThrow();
  });

  it('uses the source Nyquist frequency and rejects reversed/equal bands', () => {
    expect(() => audioAnalysisFilters({ highpassHz: 4000 }, 8000)).toThrow();
    expect(() => audioAnalysisFilters({ highpassHz: 3000, lowpassHz: 3000 }, 48000)).toThrow();
    expect(() => audioAnalysisFilters({ highpassHz: 4000, lowpassHz: 3000 }, 48000)).toThrow();
    expect(() => audioAnalysisFilters({}, NaN)).toThrow();
  });
});
