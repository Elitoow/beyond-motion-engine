/**
 * Timeline: the single source of truth for time in PAE.
 *
 * Three time domains must never drift:
 *   seconds (artistic intent)
 *   frames  (motion integration; integer, exact)
 *   samples (audio; integer, exact)
 *
 * Both conversions go through one rational, so a frame boundary lands on the
 * same sample every time and an audiovisual cut cannot split a sample.
 */

export class Timeline {
  /**
   * @param {number} sampleRate samples per second (integer)
   * @param {number} frameRate  frames per second (integer)
   * @param {number} durationSec
   */
  constructor(sampleRate, frameRate, durationSec) {
    if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be a positive integer");
    if (!Number.isInteger(frameRate) || frameRate <= 0) throw new RangeError("frameRate must be a positive integer");
    if (!(durationSec >= 0)) throw new RangeError("durationSec must be >= 0");
    this.sampleRate = sampleRate;
    this.frameRate = frameRate;
    this.durationSec = durationSec;
    this.length = Math.round(durationSec * sampleRate);
  }

  /** Seconds -> frame index (floor). */
  secondsToFrame(sec) {
    return Math.floor(sec * this.frameRate + 1e-9);
  }

  /** Frame index -> seconds. */
  frameToSeconds(frame) {
    return frame / this.frameRate;
  }

  /** Seconds -> sample index (round, so a boundary is never half a sample). */
  secondsToSample(sec) {
    return Math.round(sec * this.sampleRate);
  }

  /** Sample index -> seconds. */
  sampleToSeconds(sample) {
    return sample / this.sampleRate;
  }

  /** Frame -> sample, exact for frame rates that divide the sample rate. */
  frameToSample(frame) {
    return Math.round((frame * this.sampleRate) / this.frameRate);
  }

  /** Sample -> frame (floor). */
  sampleToFrame(sample) {
    return Math.floor((sample * this.frameRate) / this.sampleRate + 1e-9);
  }

  /** Clamp seconds into [0, duration]. */
  clampTime(sec) {
    return Math.max(0, Math.min(this.durationSec, sec));
  }

  /** Whether a frame-accurate mapping is exact (no rounding drift). */
  get exactFrameMapping() {
    return this.sampleRate % this.frameRate === 0;
  }
}

/**
 * Convert a sample index to a frame boundary using exact integer maths.
 * Used when a motion system says "play at frame 137" and audio must agree.
 */
export function frameToSampleExact(frame, sampleRate, frameRate) {
  return Math.round((frame * sampleRate) / frameRate);
}
