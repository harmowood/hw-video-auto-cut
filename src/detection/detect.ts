import { maskToIntervals, type Interval } from '../core/intervals.js';
import { applyMargin } from '../core/margin.js';
import { levelsToMask, orMasks, type Mask } from '../core/mask.js';
import { smooth } from '../core/smoothing.js';

export type DetectionMode = 'motion' | 'audio' | 'combined' | 'auto';
export type EffectiveMode = Exclude<DetectionMode, 'auto'>;
export type AudioState = 'not-analyzed' | 'missing' | 'silent' | 'below-threshold' | 'active';

export interface DetectionOptions {
  readonly mode: DetectionMode;
  /** Unorm16 thresholds, explicitly supplied until real-recording validation sets defaults. */
  readonly motionThreshold: number;
  readonly audioThreshold: number;
  /** Integer timebase frames. Margins may be negative; minimum lengths may not. */
  readonly marginBefore?: number;
  readonly marginAfter?: number;
  readonly minCut?: number;
  readonly minClip?: number;
}

export interface DetectionSources {
  /** Authoritative video extent; truncate or false-pad before classification/postprocessing. */
  readonly videoFrameCount?: number;
  readonly motion: () => Promise<number[]>;
  /** Absent when the selected media has no audio track. */
  readonly audio?: () => Promise<number[]>;
}

export interface DetectionWarning {
  readonly code: 'audio-missing' | 'audio-silent' | 'continuous-audio';
  readonly message: string;
}

export interface DetectionResult {
  readonly frameCount: number;
  readonly requestedMode: DetectionMode;
  readonly effectiveMode: EffectiveMode;
  readonly audioState: AudioState;
  readonly settings: Required<DetectionOptions>;
  readonly warnings: DetectionWarning[];
  readonly mask: Mask;
  readonly kept: Interval[];
}

function validateLevels(levels: readonly number[]): void {
  if (levels.length === 0) throw new Error('Analysis returned no frames');
  if (levels.some((v) => !Number.isInteger(v) || v < 0 || v > 65535)) {
    throw new Error('Analysis levels must be Unorm16 integers');
  }
}

/** Select a mode, threshold and combine levels, then apply margin and smoothing once. */
export async function detect(
  sources: DetectionSources,
  options: DetectionOptions,
): Promise<DetectionResult> {
  if (!['motion', 'audio', 'combined', 'auto'].includes(options.mode)) {
    throw new Error('Unknown detection mode');
  }
  for (const value of [options.motionThreshold, options.audioThreshold]) {
    if (!Number.isInteger(value) || value < 0 || value > 65535) {
      throw new Error('Thresholds must be Unorm16 integers');
    }
  }
  const settings = {
    marginBefore: 0,
    marginAfter: 0,
    minCut: 0,
    minClip: 0,
    mode: options.mode,
    motionThreshold: options.motionThreshold,
    audioThreshold: options.audioThreshold,
    ...(options.marginBefore === undefined ? {} : { marginBefore: options.marginBefore }),
    ...(options.marginAfter === undefined ? {} : { marginAfter: options.marginAfter }),
    ...(options.minCut === undefined ? {} : { minCut: options.minCut }),
    ...(options.minClip === undefined ? {} : { minClip: options.minClip }),
  };
  for (const value of [
    settings.marginBefore,
    settings.marginAfter,
    settings.minCut,
    settings.minClip,
  ]) {
    if (!Number.isSafeInteger(value)) throw new Error('Durations must be integer frames');
  }
  if (settings.minCut < 0 || settings.minClip < 0)
    throw new Error('Minimum lengths cannot be negative');

  const frameCount = sources.videoFrameCount;
  if (frameCount !== undefined && (!Number.isSafeInteger(frameCount) || frameCount <= 0)) {
    throw new Error('Video frame count must be a positive integer');
  }
  const fit = (mask: Mask): Mask =>
    frameCount === undefined
      ? mask
      : Array.from({ length: frameCount }, (_, i) => mask[i] ?? false);
  const warnings: DetectionWarning[] = [];
  let audioState: AudioState = sources.audio === undefined ? 'missing' : 'not-analyzed';
  let effectiveMode: EffectiveMode = options.mode === 'auto' ? 'motion' : options.mode;
  let audioMask: Mask = [];
  if (options.mode !== 'motion') {
    if (sources.audio === undefined) {
      if (options.mode === 'audio') throw new Error('Audio mode requires an audio track');
      effectiveMode = 'motion';
      warnings.push({ code: 'audio-missing', message: 'No audio track; using motion mode.' });
    } else {
      const levels = await sources.audio();
      validateLevels(levels);
      audioMask = fit(levelsToMask(levels, options.audioThreshold));
      audioState = levels.slice(0, frameCount).every((v) => v === 0)
        ? 'silent'
        : audioMask.some(Boolean)
          ? 'active'
          : 'below-threshold';
      if (options.mode === 'audio' && audioState === 'silent') {
        throw new Error('Audio track is entirely silent; refusing an audio-only cut');
      }
      if (options.mode === 'auto') {
        effectiveMode = audioState === 'silent' ? 'motion' : 'combined';
        if (audioState === 'silent') {
          warnings.push({
            code: 'audio-silent',
            message: 'Audio track is silent; using motion mode.',
          });
        }
      }
      if (effectiveMode === 'combined' && audioState !== 'silent' && audioMask.every(Boolean)) {
        warnings.push({
          code: 'continuous-audio',
          message: 'Audio exceeds the threshold throughout; background music may prevent cuts.',
        });
      }
    }
  }
  // Silent audio must never make a threshold of zero keep every frame in combined mode.
  if (audioState === 'silent') audioMask.fill(false);
  let mask = audioMask;
  if (effectiveMode !== 'audio') {
    const motion = await sources.motion();
    validateLevels(motion);
    const motionMask = fit(levelsToMask(motion, options.motionThreshold));
    mask = effectiveMode === 'combined' ? orMasks(motionMask, audioMask) : motionMask;
  }
  mask = smooth(
    applyMargin(mask, settings.marginBefore, settings.marginAfter),
    settings.minCut,
    settings.minClip,
  );
  return {
    frameCount: mask.length,
    requestedMode: options.mode,
    effectiveMode,
    audioState,
    settings,
    warnings,
    mask,
    kept: maskToIntervals(mask),
  };
}
