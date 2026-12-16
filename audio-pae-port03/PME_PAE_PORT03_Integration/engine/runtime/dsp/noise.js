/**
 * Noise generators.
 *
 * White noise is only the raw material. Perceptually useful noise is shaped:
 * pink (1/f) for rain/wind beds, brown (1/f^2) for rumble and rumble-like
 * mass, blue for hiss and air, and band-limited variants for texture layering.
 */

import { Rng } from "./rng.js";

/** White noise in [-1, 1]. */
export function white(out, rng, start = 0, end = out.length) {
  for (let i = start; i < end; i++) out[i] = rng.float(-1, 1);
  return out;
}

/**
 * Pink noise via the Paul Kellet refined filter (−3 dB/oct).
 * Cheap, stable, and close enough to 1/f for beds.
 */
export function pink(out, rng, start = 0, end = out.length) {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = start; i < end; i++) {
    const w = rng.float(-1, 1);
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  return out;
}

/** Brown / red noise via leaky integrator (−6 dB/oct). */
export function brown(out, rng, start = 0, end = out.length, leak = 0.995) {
  let last = 0;
  for (let i = start; i < end; i++) {
    const w = rng.float(-1, 1);
    last = (last + 0.02 * w) / 1.02;
    out[i] = last * 3.5;
  }
  return out;
}

/** Blue noise (differentiated white) — +3 dB/oct, airy. */
export function blue(out, rng, start = 0, end = out.length) {
  let prev = 0;
  for (let i = start; i < end; i++) {
    const w = rng.float(-1, 1);
    out[i] = (w - prev) * 0.5;
    prev = w;
  }
  return out;
}

/**
 * Band-limited noise using a random-signal + SVF bandpass.
 * Produces the narrow "shhh" character used for rain-on-glass and hiss layers.
 */
export function bandNoise(out, rng, sampleRate, centerHz, q = 1.2, gain = 1, start = 0, end = out.length) {
  // State-variable filter (Chamberlin) — stable, cheap, good for noise beds.
  const f = 2 * Math.sin((Math.PI * Math.min(centerHz, sampleRate * 0.45)) / sampleRate);
  const damp = 1 / Math.max(0.5, q);
  let low = 0, band = 0;
  for (let i = start; i < end; i++) {
    const input = rng.float(-1, 1);
    low += f * band;
    const high = input - low - damp * band;
    band += f * high;
    out[i] = band * gain;
  }
  return out;
}

/** Velvet noise: sparse impulses. Excellent for rain droplets and grains. */
export function velvet(out, rng, densityPerSec, sampleRate, start = 0, end = out.length, amp = 1) {
  const p = Math.min(1, Math.max(0, densityPerSec / sampleRate));
  for (let i = start; i < end; i++) {
    out[i] = rng.chance(p) ? (rng.chance(0.5) ? amp : -amp) : 0;
  }
  return out;
}

/** Poisson-distributed impulse train — irregular clicks/grains. */
export function poissonBursts(out, rng, sampleRate, ratePerSec, start = 0, end = out.length, amp = 1) {
  const meanGap = sampleRate / Math.max(0.001, ratePerSec);
  let i = start;
  while (i < end) {
    out[i] += rng.chance(0.5) ? amp : -amp;
    i += Math.max(1, Math.round(-Math.log(Math.max(1e-9, rng.next())) * meanGap));
  }
  return out;
}

/** Fill an AudioBuffer channel with the given noise colour. */
export function fillNoise(buf, rng, colour = "white", channel = 0, start = 0, end = buf.length) {
  const data = buf.channels[channel];
  switch (colour) {
    case "white": return white(data, rng, start, end);
    case "pink": return pink(data, rng, start, end);
    case "brown": return brown(data, rng, start, end);
    case "blue": return blue(data, rng, start, end);
    default: throw new RangeError(`Unknown noise colour: ${colour}`);
  }
}

/** Convenience constructor for a standalone noise buffer. */
export function noiseBuffer(length, sampleRate, colour = "white", seed = 0) {
  const { AudioBuffer } = {};
  const bufLen = Math.max(1, Math.round(length));
  const out = new Float32Array(bufLen);
  const rng = new Rng(seed);
  switch (colour) {
    case "pink": pink(out, rng); break;
    case "brown": brown(out, rng); break;
    case "blue": blue(out, rng); break;
    default: white(out, rng);
  }
  return out;
}
