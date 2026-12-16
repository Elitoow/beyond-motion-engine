/**
 * Procedural sources for the Living Sound ecosystem.
 *
 * These cover holes the soundbank cannot fill with a verified CC0 recording.
 * Each is labelled `synthetic` wherever it surfaces — never presented as a
 * recording.
 *
 * The rule applied when deciding what belongs here: synthesis is acceptable when
 * the source is *textural and sustained* (a tyre bed, an insect layer, a wind
 * through a window), because those are statistical signals that synthesis can
 * genuinely reproduce. Synthesis is NOT used for identifiable discrete events
 * with a recognisable identity (a dog bark, an owl call), because a mathematical
 * approximation there is worse than silence — those sources are left as gaps and
 * declared, so the scene is designed around their absence rather than faking them.
 */

import { AudioBuffer, clamp, dbToGain } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { white, pink, brown } from "../dsp/noise.js";
import { Biquad } from "../dsp/biquad.js";

const TAU = Math.PI * 2;

/** Fill a stereo buffer from a per-channel generator. */
function synthStereo(durationSec, sampleRate, fn) {
  const n = Math.max(1, Math.round(durationSec * sampleRate));
  const out = new AudioBuffer(2, n, sampleRate);
  fn(out.channels[0], out.channels[1], n, sampleRate);
  return out;
}

/** Slow random walk used to shape filter cutoffs. */
function walker(rng, rate, depth) {
  let v = 0, target = rng.float(-1, 1), acc = 0;
  return {
    step(dt) {
      acc += dt;
      if (acc > 1 / rate) { acc = 0; target = rng.float(-1, 1); }
      v += (target - v) * 0.05;
      return v * depth;
    },
  };
}

/** Tyre/road bed: broadband rolling noise with speed-dependent colour. */
export function tyreRoad(durationSec, sampleRate, seed = 0, { gainDb = -24 } = {}) {
  const rng = new Rng(seed);
  return synthStereo(durationSec, sampleRate, (l, r, n, sr) => {
    pink(l, rng.fork("l"));
    pink(r, rng.fork("r"));
    brown(l, rng.fork("bl"), 0, n, 0.992);
    brown(r, rng.fork("br"), 0, n, 0.992);

    // Road noise is a low-mid rumble with a broad hiss on top.
    const rumbleL = new Biquad("lowpass", sr).set("lowpass", 320, 0.7);
    const rumbleR = new Biquad("lowpass", sr).set("lowpass", 320, 0.7);
    rumbleL.processInPlace(l);
    rumbleR.processInPlace(r);

    const wL = walker(rng.fork("wl"), 0.7, 0.5);
    const wR = walker(rng.fork("wr"), 0.7, 0.5);
    const g = dbToGain(gainDb);
    const block = Math.round(0.02 * sr);
    let cutL = 1, cutR = 1;
    let sL = 0, sR = 0;
    for (let i = 0; i < n; i++) {
      if (i % block === 0) {
        const dt = block / sr;
        const fL = 900 + 700 * (0.5 + wL.step(dt) * 0.5);
        const fR = 900 + 700 * (0.5 + wR.step(dt) * 0.5);
        cutL = 1 - Math.exp((-TAU * fL) / sr);
        cutR = 1 - Math.exp((-TAU * fR) / sr);
      }
      sL += cutL * (l[i] - sL);
      sR += cutR * (r[i] - sR);
      l[i] = sL * g;
      r[i] = sR * g;
    }
  });
}

/** Wind through a partly open window: narrow, whistling, resonant. */
export function windowWind(durationSec, sampleRate, seed = 0, { gainDb = -29 } = {}) {
  const rng = new Rng(seed);
  return synthStereo(durationSec, sampleRate, (l, r, n, sr) => {
    pink(l, rng.fork("l"));
    pink(r, rng.fork("r"));

    const wL = walker(rng.fork("wl"), 0.9, 0.6);
    const wR = walker(rng.fork("wr"), 0.9, 0.6);
    const g = dbToGain(gainDb);
    const block = Math.round(0.02 * sr);
    // A resonant band that sweeps: that is what makes wind "whistle".
    let bandL = { low: 0, band: 0 }, bandR = { low: 0, band: 0 };
    let fL = 0.05, fR = 0.05, damp = 0.6;
    for (let i = 0; i < n; i++) {
      if (i % block === 0) {
        const dt = block / sr;
        const cL = 620 + 520 * (0.5 + wL.step(dt) * 0.5);
        const cR = 640 + 500 * (0.5 + wR.step(dt) * 0.5);
        fL = 2 * Math.sin((Math.PI * Math.min(cL, sr * 0.45)) / sr);
        fR = 2 * Math.sin((Math.PI * Math.min(cR, sr * 0.45)) / sr);
      }
      bandL.low += fL * bandL.band;
      const hiL = l[i] * 0.02 - bandL.low - damp * bandL.band;
      bandL.band += fL * hiL;

      bandR.low += fR * bandR.band;
      const hiR = r[i] * 0.02 - bandR.low - damp * bandR.band;
      bandR.band += fR * hiR;

      l[i] = bandL.band * g * 6;
      r[i] = bandR.band * g * 6;
    }
  });
}

/**
 * Insect layer: sparse high-frequency stridulation.
 *
 * Rendered as many short chirp grains at irregular intervals, not as a
 * continuous tone, because a constant high band reads as electronic hiss.
 */
export function insects(durationSec, sampleRate, seed = 0, { gainDb = -33, density = 9 } = {}) {
  const rng = new Rng(seed);
  return synthStereo(durationSec, sampleRate, (l, r, n, sr) => {
    const g = dbToGain(gainDb);
    const count = Math.round(durationSec * density);
    for (let k = 0; k < count; k++) {
      const start = rng.int(0, n - 1);
      const pan = rng.float(-0.8, 0.8);
      const gl = Math.cos(((pan + 1) * Math.PI) / 4);
      const gr = Math.sin(((pan + 1) * Math.PI) / 4);
      // A stridulation is a short burst of amplitude-modulated tone.
      const len = Math.min(n - start, Math.round(sr * rng.float(0.03, 0.09)));
      const f0 = rng.float(4200, 6800);
      const am = rng.float(60, 130);
      const amp = rng.float(0.25, 1.0) * g;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.sin(Math.PI * (i / len)) ** 2;
        const v = Math.sin(TAU * f0 * t) * (0.55 + 0.45 * Math.sin(TAU * am * t)) * env * amp;
        l[start + i] += v * gl;
        r[start + i] += v * gr;
      }
    }
    // Very light high-pass so no DC is introduced.
    const hp = new Biquad("highpass", sr).set("highpass", 1800, 0.7);
    hp.processInPlace(l);
    hp.processInPlace(r);
  });
}

/**
 * Factory whistle: a distant, reverberant tonal call.
 *
 * This one is a burst source, not a bed: it exists to punctuate the industrial
 * scene. It is built from a small harmonic stack with a slow swell so it reads
 * as a real industrial whistle rather than a beep.
 */
export function factoryWhistle(durationSec, sampleRate, seed = 0, { gainDb = -32 } = {}) {
  const rng = new Rng(seed);
  return synthStereo(durationSec, sampleRate, (l, r, n, sr) => {
    const base = rng.float(360, 420);
    const partials = [
      { r: 1, a: 0.45 },
      { r: 2, a: 0.22 },
      { r: 3.01, a: 0.14 },
      { r: 4.02, a: 0.07 },
      { r: 5.4, a: 0.04 },
    ];
    const g = dbToGain(gainDb);
    const attack = Math.round(sr * 0.35);
    const release = Math.round(sr * 0.9);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let v = 0;
      for (const p of partials) {
        v += Math.sin(TAU * base * p.r * t + p.r * 1.3) * p.a;
      }
      let env = 1;
      if (i < attack) env = i / attack;
      else if (i > n - release) env = (n - i) / release;
      // Slight pitch sag, as steam pressure drops.
      const sag = 1 - 0.012 * (i / n);
      const s = v * env * g * sag;
      l[i] = s;
      r[i] = s;
    }
  });
}

/** Dripping: a resonant decaying blip with a randomised pitch. */
export function drip(durationSec, sampleRate, seed = 0, { gainDb = -32 } = {}) {
  const rng = new Rng(seed);
  return synthStereo(durationSec, sampleRate, (l, r, n, sr) => {
    const f = rng.float(900, 1700);
    const g = dbToGain(gainDb);
    const len = Math.min(n, Math.round(sr * 0.09));
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.exp(-t / 0.014);
      const v = Math.sin(TAU * f * t) * env * g;
      l[i] = v;
      r[i] = v * 0.92;
    }
  });
}

export const PROCEDURAL_SOURCES = {
  tyre_road: tyreRoad,
  window_wind: windowWind,
  insects,
  factory_whistle: factoryWhistle,
  drip,
};
