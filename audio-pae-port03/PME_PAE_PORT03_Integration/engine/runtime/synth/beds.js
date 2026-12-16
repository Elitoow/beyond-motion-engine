/**
 * Procedural ambient beds.
 *
 * These fill the layers a recording cannot provide (room tone, air, sub-rumble)
 * or where synthesis is genuinely the better tool. Each generator returns a
 * stereo AudioBuffer spanning the requested duration. They are deterministic:
 * the Rng is seeded per layer.
 *
 * Crucially, none of these pretend to be a recording. They are labelled
 * `source_type: "synthetic"` everywhere they surface.
 */

import { AudioBuffer } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { white, pink, brown } from "../dsp/noise.js";
import { Biquad } from "../dsp/biquad.js";

/** Slow random modulation used to stop beds sounding static. */
function modulate(out, rng, sampleRate, { amount = 0.25, rate = 0.08, phase = 0 } = {}) {
  let value = 0;
  let target = rng.float(-1, 1);
  let idx = 0;
  const block = Math.max(1, Math.round(sampleRate / 20));
  for (let i = 0; i < out.length; i++) {
    if (i % block === 0) {
      target = rng.float(-1, 1);
      idx++;
    }
    value += (target - value) * rate * 0.02;
    out[i] *= 1 + amount * value;
  }
  return out;
}

function stereoFrom(channels, sampleRate) {
  const buf = new AudioBuffer(2, channels[0].length, sampleRate);
  buf.channels[0].set(channels[0]);
  buf.channels[1].set(channels[1]);
  return buf;
}

/** Rain hiss: band-limited noise + sparse droplet transients. */
export function rainHiss(durationSec, sampleRate, seed, { intensity = 0.6 } = {}) {
  const n = Math.round(durationSec * sampleRate);
  const rng = new Rng(seed);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  // Shape: high-pass to remove rumble, shelf to add air, then lowpass.
  const hp = new Biquad("highpass", sampleRate).set("highpass", 400, 0.7);
  const lp = new Biquad("lowpass", sampleRate).set("lowpass", 7200, 0.6);
  hp.processInPlace(l);
  hp.processInPlace(r);
  lp.processInPlace(l);
  lp.processInPlace(r);

  modulate(l, rng.fork("ml"), sampleRate, { amount: 0.18, rate: 0.05 });
  modulate(r, rng.fork("mr"), sampleRate, { amount: 0.18, rate: 0.05 });

  // Droplets: tiny filtered clicks, denser at higher intensity.
  const drops = Math.round(durationSec * (28 + 40 * intensity));
  for (let k = 0; k < drops; k++) {
    const pos = rng.int(0, n - 1);
    const pan = rng.float(-0.8, 0.8);
    const amp = rng.float(0.02, 0.09) * (0.5 + intensity);
    const len = Math.min(n - pos, Math.round(sampleRate * 0.012));
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (sampleRate * 0.0025));
      const v = rng.gaussian() * amp * env;
      const gl = Math.cos(((pan + 1) * Math.PI) / 4);
      const gr = Math.sin(((pan + 1) * Math.PI) / 4);
      l[pos + i] += v * gl;
      r[pos + i] += v * gr;
    }
  }

  const buf = stereoFrom([l, r], sampleRate);
  buf.scale(0.9);
  return buf;
}

/** Room tone: very low, slowly drifting rumble plus faint air. */
export function roomTone(durationSec, sampleRate, seed) {
  const n = Math.round(durationSec * sampleRate);
  const rng = new Rng(seed);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  brown(l, rng.fork("l"), 0, n, 0.998);
  brown(r, rng.fork("r"), 0, n, 0.998);
  const lp = new Biquad("lowpass", sampleRate).set("lowpass", 420, 0.7);
  const lp2 = new Biquad("lowpass", sampleRate).set("lowpass", 420, 0.7);
  lp.processInPlace(l);
  lp2.processInPlace(r);
  modulate(l, rng.fork("ml"), sampleRate, { amount: 0.3, rate: 0.04 });
  modulate(r, rng.fork("mr"), sampleRate, { amount: 0.3, rate: 0.04 });
  const buf = stereoFrom([l, r], sampleRate);
  buf.scale(0.5);
  return buf;
}

/** Open air: a wide, very quiet high-frequency bed. */
export function airBed(durationSec, sampleRate, seed) {
  const n = Math.round(durationSec * sampleRate);
  const rng = new Rng(seed);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));
  const hp = new Biquad("highpass", sampleRate).set("highpass", 1800, 0.6);
  const lp = new Biquad("lowpass", sampleRate).set("lowpass", 9000, 0.7);
  hp.processInPlace(l); hp.processInPlace(r);
  lp.processInPlace(l); lp.processInPlace(r);
  modulate(l, rng.fork("ml"), sampleRate, { amount: 0.45, rate: 0.05 });
  modulate(r, rng.fork("mr"), sampleRate, { amount: 0.45, rate: 0.05 });
  const buf = stereoFrom([l, r], sampleRate);
  buf.scale(0.35);
  return buf;
}

/** City rumble: low, periodic swell, no intelligible detail. */
export function cityRumble(durationSec, sampleRate, seed) {
  const n = Math.round(durationSec * sampleRate);
  const rng = new Rng(seed);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  brown(l, rng.fork("l"), 0, n, 0.997);
  brown(r, rng.fork("r"), 0, n, 0.997);
  const lp = new Biquad("lowpass", sampleRate).set("lowpass", 700, 0.6);
  lp.processInPlace(l); lp.processInPlace(r);
  // Slow traffic swell every ~7 s.
  const period = sampleRate * rng.float(6.5, 8.5);
  for (let i = 0; i < n; i++) {
    const swell = 0.75 + 0.25 * Math.sin((2 * Math.PI * i) / period);
    l[i] *= swell;
    r[i] *= swell;
  }
  modulate(l, rng.fork("ml"), sampleRate, { amount: 0.2, rate: 0.04 });
  modulate(r, rng.fork("mr"), sampleRate, { amount: 0.2, rate: 0.04 });
  const buf = stereoFrom([l, r], sampleRate);
  buf.scale(0.55);
  return buf;
}

/** Machine hum: tonal low drone with mild beating and a filtered noise skirt. */
export function machineHum(durationSec, sampleRate, seed) {
  const n = Math.round(durationSec * sampleRate);
  const rng = new Rng(seed);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const base = rng.float(52, 64);
  const partials = [
    { ratio: 1, amp: 0.5 },
    { ratio: 2, amp: 0.24 },
    { ratio: 3, amp: 0.11 },
    { ratio: 4.01, amp: 0.05 },
    { ratio: 6, amp: 0.03 },
  ];
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (const p of partials) {
      v += Math.sin(2 * Math.PI * base * p.ratio * t + p.ratio) * p.amp;
    }
    // slow beating between the two sides gives it width
    const beat = 0.12 * Math.sin(2 * Math.PI * 0.17 * t);
    l[i] = v * (1 + beat) * 0.5;
    r[i] = v * (1 - beat) * 0.5;
  }
  const skirt = new Float32Array(n);
  pink(skirt, rng.fork("skirt"));
  const bp = new Biquad("bandpass", sampleRate).set("bandpass", 320, 0.8);
  bp.processInPlace(skirt);
  for (let i = 0; i < n; i++) {
    l[i] += skirt[i] * 0.25;
    r[i] += skirt[i] * 0.25;
  }
  const buf = stereoFrom([l, r], sampleRate);
  buf.scale(0.6);
  return buf;
}

export const BED_GENERATORS = {
  rainHiss, roomTone, airBed, cityRumble, machineHum,
};

/** Render a named bed. */
export function renderBed(generator, durationSec, sampleRate, seed, opts = {}) {
  const fn = BED_GENERATORS[generator];
  if (!fn) throw new RangeError(`Unknown ambient bed generator "${generator}"`);
  return fn(durationSec, sampleRate, seed, opts);
}
