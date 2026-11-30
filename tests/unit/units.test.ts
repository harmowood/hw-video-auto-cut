import { describe, expect, it } from 'vitest';
import {
  durationToFrames,
  parseDuration,
  parseThreshold,
  roundHalfAwayFromZero,
  toUnorm16,
} from '../../src/core/units.js';

describe('roundHalfAwayFromZero', () => {
  it('rounds .5 away from zero for both signs', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3);
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3);
    expect(roundHalfAwayFromZero(0.4)).toBe(0);
    expect(roundHalfAwayFromZero(-0.4)).toBe(-0);
  });
});

describe('toUnorm16', () => {
  it('maps 0..1 onto 0..65535 and clamps', () => {
    expect(toUnorm16(0)).toBe(0);
    expect(toUnorm16(1)).toBe(65535);
    expect(toUnorm16(2)).toBe(65535);
    expect(toUnorm16(-1)).toBe(0);
    expect(toUnorm16(Number.NaN)).toBe(0);
  });
  it('matches the quantized default thresholds', () => {
    expect(toUnorm16(0.04)).toBe(2621);
    expect(toUnorm16(0.02)).toBe(1311);
  });
});

describe('parseThreshold', () => {
  it('accepts plain numbers, percent, and dB', () => {
    expect(parseThreshold('0.04')).toBe(2621);
    expect(parseThreshold('4%')).toBe(2621);
    expect(parseThreshold('0dB')).toBe(65535);
    expect(parseThreshold('-20dB')).toBe(toUnorm16(0.1));
  });
  it('rejects out-of-range and malformed values', () => {
    expect(() => parseThreshold('1.5')).toThrow();
    expect(() => parseThreshold('-1')).toThrow();
    expect(() => parseThreshold('abc')).toThrow();
  });
});

describe('parseDuration / durationToFrames', () => {
  it('treats a bare number as seconds (ADR 0001)', () => {
    expect(durationToFrames(parseDuration('0.2'), 30)).toBe(6);
    expect(durationToFrames(parseDuration('0.2s'), 30)).toBe(6);
    expect(durationToFrames(parseDuration('200ms'), 30)).toBe(6);
  });
  it('supports explicit frames', () => {
    expect(durationToFrames(parseDuration('6f'), 24)).toBe(6);
    expect(() => parseDuration('1.5f')).toThrow();
  });
  it('rounds seconds to whole frames, half away from zero', () => {
    expect(durationToFrames(parseDuration('0.5s'), 25)).toBe(13);
    expect(durationToFrames(parseDuration('-0.5s'), 25)).toBe(-13);
  });
  it('rejects unknown units', () => {
    expect(() => parseDuration('3 parsecs')).toThrow();
    expect(() => parseDuration('2h')).toThrow();
  });
});
