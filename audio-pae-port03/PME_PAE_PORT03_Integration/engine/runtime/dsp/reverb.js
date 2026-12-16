/**
 * Spatial processing: reverb, early reflections, distance cues.
 *
 * The reverb is a Freeverb-family Schroeder network (parallel damped comb
 * filters feeding series allpass diffusers) plus an explicit early-reflection
 * tap network. Both are needed: combs give the tail, early taps give the room
 * its size and material. Distance is modelled with level loss, air absorption
 * (distance-dependent lowpass), and a wet/dry shift — not with gain alone.
 */

import { Biquad } from "./biquad.js";

const COMB_TUNING = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASS_TUNING = [556, 441, 341, 225];
const STEREO_SPREAD = 23;

class Comb {
  constructor(size, feedback, damp) {
    this.buf = new Float32Array(Math.max(1, Math.round(size)));
    this.idx = 0;
    this.feedback = feedback;
    this.damp = damp;
    this.filterStore = 0;
  }

  process(x) {
    const out = this.buf[this.idx];
    this.filterStore = out * (1 - this.damp) + this.filterStore * this.damp;
    this.buf[this.idx] = x + this.filterStore * this.feedback;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

class Allpass {
  constructor(size, feedback = 0.5) {
    this.buf = new Float32Array(Math.max(1, Math.round(size)));
    this.idx = 0;
    this.feedback = feedback;
  }

  process(x) {
    const bufOut = this.buf[this.idx];
    const out = -x + bufOut;
    this.buf[this.idx] = x + bufOut * this.feedback;
    if (++this.idx >= this.buf.length) this.idx = 0;
    return out;
  }
}

/**
 * Stereo reverb.
 *
 * roomSize 0..1 → comb feedback (0.7..0.98)
 * damping  0..1 → high-frequency absorption in the tail
 * width    0..1 → stereo spread of the tail
 */
export class Reverb {
  constructor(sampleRate, { roomSize = 0.72, damping = 0.35, width = 1, preDelay = 0.012 } = {}) {
    this.sampleRate = sampleRate;
    const scale = sampleRate / 44100;
    this.roomSize = roomSize;
    this.damping = damping;
    this.width = width;

    this.preDelaySamples = Math.max(0, Math.round(preDelay * sampleRate));
    this.preBufL = new Float32Array(this.preDelaySamples + 1);
    this.preBufR = new Float32Array(this.preDelaySamples + 1);
    this.preIdx = 0;

    const feedback = 0.7 + roomSize * 0.28;
    const damp = damping * 0.9;

    this.combsL = COMB_TUNING.map((t) => new Comb(t * scale, feedback, damp));
    this.combsR = COMB_TUNING.map((t) => new Comb((t + STEREO_SPREAD) * scale, feedback, damp));
    this.apsL = ALLPASS_TUNING.map((t) => new Allpass(t * scale, 0.5));
    this.apsR = ALLPASS_TUNING.map((t) => new Allpass((t + STEREO_SPREAD) * scale, 0.5));
  }

  /** Reconfigure without rebuilding delay lines. */
  configure({ roomSize, damping, width } = {}) {
    if (roomSize !== undefined) {
      this.roomSize = roomSize;
      const fb = 0.7 + roomSize * 0.28;
      for (const c of [...this.combsL, ...this.combsR]) c.feedback = fb;
    }
    if (damping !== undefined) {
      this.damping = damping;
      for (const c of [...this.combsL, ...this.combsR]) c.damp = damping * 0.9;
    }
    if (width !== undefined) this.width = width;
    return this;
  }

  /**
   * Process stereo input arrays in place, writing wet signal back.
   * `wet` mixes dry (0) to fully wet (1). Returns the same arrays.
   */
  process(left, right, wet = 0.28, start = 0, end = left.length) {
    const n = end - start;
    if (n <= 0) return this;
    const pd = this.preDelaySamples;

    for (let i = 0; i < n; i++) {
      const idx = start + i;
      let inL = left[idx];
      let inR = right[idx];

      if (pd > 0) {
        const readIdx = this.preIdx;
        const outL = this.preBufL[readIdx];
        const outR = this.preBufR[readIdx];
        this.preBufL[readIdx] = inL;
        this.preBufR[readIdx] = inR;
        this.preIdx = (this.preIdx + 1) % this.preBufL.length;
        inL = outL;
        inR = outR;
      }

      const input = (inL + inR) * 0.015;
      let outL = 0, outR = 0;
      for (let c = 0; c < this.combsL.length; c++) {
        outL += this.combsL[c].process(input);
        outR += this.combsR[c].process(input);
      }
      for (let a = 0; a < this.apsL.length; a++) {
        outL = this.apsL[a].process(outL);
        outR = this.apsR[a].process(outR);
      }

      const w1 = this.width / 2 + 0.5;
      const w2 = (1 - this.width) / 2;
      const wetL = outL * w1 + outR * w2;
      const wetR = outR * w1 + outL * w2;

      left[idx] = left[idx] * (1 - wet) + wetL * wet;
      right[idx] = right[idx] * (1 - wet) + wetR * wet;
    }
    return this;
  }
}

/**
 * Early-reflection network. Discrete taps with frequency-dependent decay
 * emulate a room boundary pattern; this is what makes a space feel like a
 * place rather than a fog.
 */
export class EarlyReflections {
  constructor(sampleRate, { size = 0.5, spread = 1 } = {}) {
    this.sampleRate = sampleRate;
    this.size = size;
    this.spread = spread;
    // Deterministic tap layout derived from size — rooms scale, patterns don't.
    const base = [
      [0.011, 0.52, -0.7], [0.017, 0.44, 0.7], [0.023, 0.38, -0.4],
      [0.031, 0.33, 0.5], [0.041, 0.28, -0.6], [0.053, 0.23, 0.35],
      [0.067, 0.19, -0.3], [0.083, 0.15, 0.25],
    ];
    this.taps = base.map(([t, g, p]) => ({
      delay: Math.max(1, Math.round(t * (0.5 + size * 1.5) * sampleRate)),
      gain: g,
      pan: p * spread,
    }));
    this.bufL = new Float32Array(Math.max(...this.taps.map((t) => t.delay)) + 1);
    this.bufR = new Float32Array(this.bufL.length);
    this.idx = 0;
  }

  process(left, right, amount = 0.18, start = 0, end = left.length) {
    if (amount <= 0) return this;
    const len = this.bufL.length;
    for (let i = start; i < end; i++) {
      this.bufL[this.idx] = left[i];
      this.bufR[this.idx] = right[i];
      let accL = 0, accR = 0;
      for (const t of this.taps) {
        let r = this.idx - t.delay;
        if (r < 0) r += len;
        const s = this.bufL[r] * 0.5 + this.bufR[r] * 0.5;
        accL += s * t.gain * (1 - t.pan) ;
        accR += s * t.gain * (1 + t.pan);
      }
      left[i] += accL * amount;
      right[i] += accR * amount;
      this.idx = (this.idx + 1) % len;
    }
    return this;
  }
}

/**
 * Distance model: maps a normalized distance (0 = at listener, 1 = far) into
 * gain, lowpass cutoff, and wet balance. Air absorption is the cue that
 * separates "loud quiet sound" from "distant sound".
 */
export function distanceModel(distance, { reflective = true } = {}) {
  const d = Math.max(0, Math.min(1, distance));
  // Inverse-distance-ish curve, but bounded so far sounds remain audible.
  const gain = 1 / (1 + 2.6 * d * d);
  const cutoff = 20000 * Math.pow(0.045, d); // ~20k -> ~900 Hz
  const wet = 0.08 + 0.62 * d * d;
  const airDb = -d * (reflective ? 2.2 : 5.5);
  return { gain, cutoff: Math.max(300, cutoff), wet, airDb };
}

/** Apply a distance cue to a mono/stereo buffer in place. */
export function applyDistance(buf, distance, opts = {}) {
  const m = distanceModel(distance, opts);
  const cutoff = m.cutoff;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const f = new Biquad("lowpass", buf.sampleRate).set("lowpass", cutoff, 0.6);
    f.processInPlace(buf.channels[c]);
  }
  buf.scale(m.gain);
  return m;
}
