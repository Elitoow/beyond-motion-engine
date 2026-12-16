/**
 * Baseline renderer — arm "A" of the A/B comparison.
 *
 * This is a deliberately *representative* simple synthesis engine, of the kind
 * that produces audio which is technically valid but perceptually poor: pure
 * oscillators, white noise through a single lowpass, an ADSR on everything, no
 * samples, no voice leading, no spacing, no humanisation.
 *
 * It is NOT degraded on purpose. It is a straightforward implementation of the
 * naive approach, matched to the PAE scene in duration, intent and loudness so
 * the comparison isolates perceptual quality rather than level.
 */

import { AudioBuffer, dbToGain } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { AudioBuffer as AB } from "../dsp/buffer.js";

const TAU = Math.PI * 2;

function adsrLocal(t, dur, a = 0.01, d = 0.1, s = 0.7, r = 0.2) {
  if (t < a) return t / a;
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d);
  if (t < dur - r) return s;
  if (t < dur) return s * (1 - (t - (dur - r)) / r);
  return 0;
}

/** Naive pad: three detuned saws through one lowpass. */
function renderPadBuffer(durationSec, sampleRate, rng, rootMidi) {
  const n = Math.round(durationSec * sampleRate);
  const out = new AB(2, n, sampleRate);
  const freq = 440 * Math.pow(2, (rootMidi - 69) / 12);
  const phases = [0, 0, 0];
  let lp = 0;
  const cutoff = 0.06;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (let k = 0; k < 3; k++) {
      const f = freq * (1 + (k - 1) * 0.004);
      phases[k] += (TAU * f) / sampleRate;
      if (phases[k] > TAU) phases[k] -= TAU;
      v += (phases[k] / Math.PI - 1) * 0.33;
    }
    lp += cutoff * (v - lp);
    const env = adsrLocal(t, durationSec, 1.2, 0.3, 0.85, 1.5);
    out.channels[0][i] = lp * env * 0.12;
    out.channels[1][i] = lp * env * 0.12;
  }
  return out;
}

/** Naive rain: white noise through a fixed lowpass with amplitude wobble. */
function renderNoiseBed(durationSec, sampleRate, rng, { cutoff = 0.05, gain = 0.1 } = {}) {
  const n = Math.round(durationSec * sampleRate);
  const out = new AB(2, n, sampleRate);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < n; i++) {
    const wl = rng.float(-1, 1);
    const wr = rng.float(-1, 1);
    lpL += cutoff * (wl - lpL);
    lpR += cutoff * (wr - lpR);
    const wobble = 1 + 0.05 * Math.sin((TAU * i) / (sampleRate * 4.7));
    out.channels[0][i] = lpL * gain * wobble;
    out.channels[1][i] = lpR * gain * wobble;
  }
  return out;
}

/** Naive melody: square-wave blips on a fixed scale, no phrasing. */
function renderMelody(durationSec, sampleRate, rng, rootMidi, notes) {
  const out = new AB(2, Math.round(durationSec * sampleRate), sampleRate);
  const scale = [0, 2, 3, 5, 7, 8, 10];
  for (let k = 0; k < notes; k++) {
    const start = (k / notes) * durationSec;
    const len = Math.min(0.45, durationSec - start);
    const midi = rootMidi + 12 + scale[rng.int(0, scale.length - 1)];
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const s0 = Math.round(start * sampleRate);
    const n = Math.round(len * sampleRate);
    let ph = 0;
    for (let i = 0; i < n && s0 + i < out.length; i++) {
      ph += (TAU * f) / sampleRate;
      if (ph > TAU) ph -= TAU;
      const sq = ph < Math.PI ? 1 : -1;
      const env = adsrLocal(i / sampleRate, len, 0.005, 0.08, 0.6, 0.1);
      const v = sq * env * 0.06;
      out.channels[0][s0 + i] += v;
      out.channels[1][s0 + i] += v;
    }
  }
  return out;
}

/**
 * Render a scene with the baseline engine.
 * @param {object} scene { duration, seed, variant }
 *   variant: "rain" | "forest" | "city" | "music"
 */
export function renderBaseline({ duration = 20, seed = 1, variant = "rain" } = {}) {
  const sampleRate = 48000;
  const rng = new Rng(seed);
  const n = Math.round(duration * sampleRate);
  const master = new AB(2, n, sampleRate);

  const add = (buf, gain = 1) => {
    const len = Math.min(buf.length, n);
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < len; i++) master.channels[c][i] += buf.channels[c][i] * gain;
    }
  };

  if (variant === "rain") {
    add(renderNoiseBed(duration, sampleRate, rng, { cutoff: 0.08, gain: 0.16 }), 1);
    add(renderPadBuffer(duration, sampleRate, rng, 57), 1);
    add(renderMelody(duration, sampleRate, rng, 57, 40), 1);
  } else if (variant === "forest") {
    add(renderNoiseBed(duration, sampleRate, rng, { cutoff: 0.02, gain: 0.1 }), 1);
    add(renderPadBuffer(duration, sampleRate, rng, 62), 1);
  } else if (variant === "city") {
    add(renderNoiseBed(duration, sampleRate, rng, { cutoff: 0.012, gain: 0.2 }), 1);
    add(renderPadBuffer(duration, sampleRate, rng, 50), 1);
  } else {
    add(renderPadBuffer(duration, sampleRate, rng, 52), 1);
    add(renderMelody(duration, sampleRate, rng, 52, 48), 1);
  }

  // Simple static compression-free trim to a comparable loudness is applied by
  // the caller so both arms are matched objectively.
  return { audio: master };
}
