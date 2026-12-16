/**
 * Bed materials for the Living Sound ecosystem.
 *
 * These are sustained textures — the continuous substrate of a place. They are
 * synthesized because a bed must be decorrelated, endlessly varying and free of
 * loop points, which a finite recording cannot be.
 *
 * The design principle throughout: a bed is a *filtered, modulated* noise field
 * whose parameters wander. Static filtering is what makes synthetic ambience
 * sound electronic; motion is what makes it sound like air.
 */

import { AudioBuffer, dbToGain } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { white, pink, brown } from "../dsp/noise.js";
import { Biquad } from "../dsp/biquad.js";

const TAU = Math.PI * 2;

/**
 * Remove DC from a channel in place.
 *
 * Brown noise is produced by a leaky integrator, so it carries a slow wander that
 * shows up as a non-zero mean over a few seconds. That is a real defect: it eats
 * headroom, biases the peak ceiling, and can click when a clip starts. Every
 * generator that uses brown noise passes through this.
 */
function removeDC(ch) {
  let mean = 0;
  for (let i = 0; i < ch.length; i++) mean += ch[i];
  mean /= ch.length;
  for (let i = 0; i < ch.length; i++) ch[i] -= mean;
  return ch;
}

function makeStereo(durationSec, sampleRate) {
  const n = Math.max(1, Math.round(durationSec * sampleRate));
  return new AudioBuffer(2, n, sampleRate);
}

/** Smooth random control signal at ~1/rate Hz. */
function control(rng, rateHz, smooth = 0.02) {
  let v = 0, target = rng.float(-1, 1), acc = 0;
  return (dt) => {
    acc += dt;
    if (acc >= 1 / rateHz) { acc = 0; target = rng.float(-1, 1); }
    v += (target - v) * smooth;
    return v;
  };
}

/** Dark room tone: the sound of an enclosed, still space. */
export function roomToneBed(durationSec, sampleRate, seed = 0, { gainDb = -26 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  brown(l, rng.fork("l"), 0, l.length, 0.9975);
  brown(r, rng.fork("r"), 0, r.length, 0.9975);

  const lpL = new Biquad("lowpass", sampleRate).set("lowpass", 420, 0.7);
  const lpR = new Biquad("lowpass", sampleRate).set("lowpass", 420, 0.7);
  lpL.processInPlace(l);
  lpR.processInPlace(r);

  const wL = control(rng.fork("wl"), 0.08);
  const wR = control(rng.fork("wr"), 0.09);
  const g = dbToGain(gainDb);
  let sL = 0, sR = 0, cL = 0.02, cR = 0.02;
  const block = Math.round(0.03 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      const fL = 260 + 220 * (0.5 + wL(dt) * 0.5);
      const fR = 250 + 230 * (0.5 + wR(dt) * 0.5);
      cL = 1 - Math.exp((-TAU * fL) / sampleRate);
      cR = 1 - Math.exp((-TAU * fR) / sampleRate);
    }
    sL += cL * (l[i] - sL);
    sR += cR * (r[i] - sR);
    l[i] = sL * g * 1.6;
    r[i] = sR * g * 1.6;
  }
  return out;
}

/** Foliage: mid-high, granular, breathing. */
export function foliageBed(durationSec, sampleRate, seed = 0, { gainDb = -21 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const hpL = new Biquad("highpass", sampleRate).set("highpass", 600, 0.7);
  const hpR = new Biquad("highpass", sampleRate).set("highpass", 600, 0.7);
  hpL.processInPlace(l);
  hpR.processInPlace(r);

  const wL = control(rng.fork("wl"), 0.5, 0.06);
  const wR = control(rng.fork("wr"), 0.46, 0.06);
  const ampL = control(rng.fork("al"), 0.3, 0.04);
  const ampR = control(rng.fork("ar"), 0.32, 0.04);

  const g = dbToGain(gainDb);
  let sL = 0, sR = 0, cL = 0.1, cR = 0.1;
  let brightL = 0, brightR = 0, cbL = 0.2, cbR = 0.2;
  const block = Math.round(0.012 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      // A wide sweep, not a narrow band: foliage brightness changes by more than
      // an octave as gusts move the canopy. Narrow modulation is what made the
      // texture read as static in the measurement.
      const fL = 900 + 7200 * (0.5 + wL(dt) * 0.5);
      const fR = 850 + 7600 * (0.5 + wR(dt) * 0.5);
      cL = 1 - Math.exp((-TAU * fL) / sampleRate);
      cR = 1 - Math.exp((-TAU * fR) / sampleRate);
      cbL = 1 - Math.exp((-TAU * (4200 + 6000 * (0.5 + ampL(dt) * 0.5))) / sampleRate);
      cbR = 1 - Math.exp((-TAU * (4000 + 6200 * (0.5 + ampR(dt) * 0.5))) / sampleRate);
    }
    sL += cL * (l[i] - sL);
    sR += cR * (r[i] - sR);
    brightL += cbL * (l[i] - brightL);
    brightR += cbR * (r[i] - brightR);
    const flutterL = 0.75 + 0.25 * (0.5 + ampL(0.0001) * 0.5);
    const flutterR = 0.75 + 0.25 * (0.5 + ampR(0.0001) * 0.5);
    // Mix a dark and a bright path so the centroid genuinely travels.
    l[i] = (sL * 0.55 + brightL * 0.45) * g * flutterL * 1.6;
    r[i] = (sR * 0.55 + brightR * 0.45) * g * flutterR * 1.6;
  }
  return out;
}

/** Canopy wind: low-mid, with strong slow swells. */
export function canopyBed(durationSec, sampleRate, seed = 0, { gainDb = -27 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const wL = control(rng.fork("wl"), 0.12, 0.02);
  const wR = control(rng.fork("wr"), 0.13, 0.02);
  const swellL = control(rng.fork("sl"), 0.06, 0.01);
  const swellR = control(rng.fork("sr"), 0.055, 0.01);
  const g = dbToGain(gainDb);
  let sL = 0, sR = 0, cL = 0.02, cR = 0.02;
  const block = Math.round(0.02 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      const fL = 420 + 700 * (0.5 + wL(dt) * 0.5);
      const fR = 400 + 740 * (0.5 + wR(dt) * 0.5);
      cL = 1 - Math.exp((-TAU * fL) / sampleRate);
      cR = 1 - Math.exp((-TAU * fR) / sampleRate);
    }
    sL += cL * (l[i] - sL);
    sR += cR * (r[i] - sR);
    const sl = 0.55 + 0.45 * (0.5 + swellL(0.0001) * 0.5);
    const sr = 0.55 + 0.45 * (0.5 + swellR(0.0001) * 0.5);
    l[i] = sL * g * sl * 1.8;
    r[i] = sR * g * sr * 1.8;
  }
  return out;
}

/** Night air: very quiet, high and thin, with almost no low content. */
export function nightAirBed(durationSec, sampleRate, seed = 0, { gainDb = -30 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const hpL = new Biquad("highpass", sampleRate).set("highpass", 1400, 0.7);
  const hpR = new Biquad("highpass", sampleRate).set("highpass", 1400, 0.7);
  hpL.processInPlace(l); hpR.processInPlace(r);

  // Two paths with independent modulation: a thin high band and a fuller
  // mid band. Cross-fading between them is what makes the centroid move; a
  // single lowpass over broadband noise barely shifts it.
  const wL = control(rng.fork("wl"), 0.35, 0.05);
  const wR = control(rng.fork("wr"), 0.33, 0.05);
  const mixL = control(rng.fork("ml"), 0.12, 0.02);
  const mixR = control(rng.fork("mr"), 0.13, 0.02);

  const g = dbToGain(gainDb);
  let hiL = 0, hiR = 0, loL = 0, loR = 0, cHi = 0.3, cLo = 0.02, mL = 0.5, mR = 0.5;
  const block = Math.round(0.015 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      const fHiL = 5000 + 9000 * (0.5 + wL(dt) * 0.5);
      const fHiR = 4800 + 9200 * (0.5 + wR(dt) * 0.5);
      cHi = 1 - Math.exp((-TAU * fHiL) / sampleRate);
      cLo = 1 - Math.exp((-TAU * 1200) / sampleRate);
      mL = 0.25 + 0.6 * (0.5 + mixL(dt) * 0.5);
      mR = 0.25 + 0.6 * (0.5 + mixR(dt) * 0.5);
    }
    hiL += cHi * (l[i] * 0.6 - hiL);
    hiR += cHi * (r[i] * 0.6 - hiR);
    loL += cLo * (l[i] - loL);
    loR += cLo * (r[i] - loR);
    l[i] = (loL * (1 - mL) + hiL * mL) * g;
    r[i] = (loR * (1 - mR) + hiR * mR) * g;
  }
  return out;
}

/** Cabin resonance: the tight, coloured space inside a car. */
export function cabinBed(durationSec, sampleRate, seed = 0, { gainDb = -33 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  brown(l, rng.fork("l"), 0, l.length, 0.999);
  brown(r, rng.fork("r"), 0, r.length, 0.999);

  // A couple of resonant modes give the small enclosed volume a character.
  for (const [f, q] of [[118, 6], [172, 5], [233, 4]]) {
    const bpL = new Biquad("bandpass", sampleRate).set("bandpass", f, q);
    const bpR = new Biquad("bandpass", sampleRate).set("bandpass", f, q);
    bpL.processInPlace(l);
    bpR.processInPlace(r);
  }
  const g = dbToGain(gainDb);
  out.scale(g * 3);
  return out;
}

/** Rain on a hard surface: dense, granular, mid-heavy. */
export function rainSurfaceBed(durationSec, sampleRate, seed = 0, { gainDb = -19, weight = 1 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const hpL = new Biquad("highpass", sampleRate).set("highpass", 380, 0.7);
  const hpR = new Biquad("highpass", sampleRate).set("highpass", 380, 0.7);
  hpL.processInPlace(l);
  hpR.processInPlace(r);

  // Rain is not a smooth hiss: it is thousands of tiny impacts. A fast
  // amplitude modulation at an irregular rate is what gives it grain.
  const grainL = control(rng.fork("gl"), 40, 0.35);
  const grainR = control(rng.fork("gr"), 43, 0.35);
  const swellL = control(rng.fork("sl"), 0.09, 0.02);
  const swellR = control(rng.fork("sr"), 0.085, 0.02);

  const g = dbToGain(gainDb) * weight;
  let sL = 0, sR = 0, cL = 0.3, cR = 0.3;
  const block = Math.round(0.01 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      const fL = 2400 + 2600 * (0.5 + swellL(dt) * 0.5);
      const fR = 2350 + 2700 * (0.5 + swellR(dt) * 0.5);
      cL = 1 - Math.exp((-TAU * fL) / sampleRate);
      cR = 1 - Math.exp((-TAU * fR) / sampleRate);
    }
    sL += cL * (l[i] - sL);
    sR += cR * (r[i] - sR);
    // Irregular grain: the modulation is itself a random walk, so there is no
    // audible flutter rate.
    const grL = 0.82 + 0.18 * (0.5 + grainL(0.0001) * 0.5);
    const grR = 0.82 + 0.18 * (0.5 + grainR(0.0001) * 0.5);
    l[i] = (sL * 0.75 + l[i] * 0.25) * g * grL;
    r[i] = (sR * 0.75 + r[i] * 0.25) * g * grR;
  }

  // Droplet transients: sparse, spatially scattered, what makes rain read as
  // water hitting a surface rather than as noise.
  const drops = Math.round(durationSec * 55);
  for (let k = 0; k < drops; k++) {
    const pos = rng.int(0, l.length - 1);
    const pan = rng.float(-0.85, 0.85);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = Math.sin(((pan + 1) * Math.PI) / 4);
    const amp = rng.float(0.01, 0.05) * g * 8;
    const f = rng.float(1400, 4200);
    const len = Math.min(l.length - pos, Math.round(sampleRate * rng.float(0.004, 0.016)));
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.exp(-t / 0.004);
      const v = Math.sin(TAU * f * t) * env * amp;
      l[pos + i] += v * gl;
      r[pos + i] += v * gr;
    }
  }
  return out;
}

/** Rain on glass/window: brighter, thinner, with a faint resonance. */
export function rainGlassBed(durationSec, sampleRate, seed = 0, { gainDb = -25 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const hpL = new Biquad("highpass", sampleRate).set("highpass", 900, 0.7);
  const hpR = new Biquad("highpass", sampleRate).set("highpass", 900, 0.7);
  const lpL = new Biquad("lowpass", sampleRate).set("lowpass", 9000, 0.7);
  const lpR = new Biquad("lowpass", sampleRate).set("lowpass", 9000, 0.7);
  hpL.processInPlace(l); hpR.processInPlace(r);
  lpL.processInPlace(l); lpR.processInPlace(r);

  // A faint pane resonance, as a real window has.
  const bpL = new Biquad("bandpass", sampleRate).set("bandpass", 640, 2.2);
  const bpR = new Biquad("bandpass", sampleRate).set("bandpass", 655, 2.2);
  const resL = new Float32Array(l.length);
  const resR = new Float32Array(r.length);
  resL.set(l); resR.set(r);
  bpL.processInPlace(resL);
  bpR.processInPlace(resR);

  const swellL = control(rng.fork("sl"), 0.11, 0.02);
  const swellR = control(rng.fork("sr"), 0.1, 0.02);
  const g = dbToGain(gainDb);
  let aL = 1, aR = 1;
  const block = Math.round(0.02 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      aL = 0.8 + 0.2 * (0.5 + swellL(dt) * 0.5);
      aR = 0.8 + 0.2 * (0.5 + swellR(dt) * 0.5);
    }
    l[i] = (l[i] * 0.8 + resL[i] * 0.55) * g * aL;
    r[i] = (r[i] * 0.8 + resR[i] * 0.55) * g * aR;
  }
  return out;
}

/** Storm wind against a structure: pressure swells, low, irregular. */
export function stormWindBed(durationSec, sampleRate, seed = 0, { gainDb = -28 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  brown(l, rng.fork("l"), 0, l.length, 0.9985);
  brown(r, rng.fork("r"), 0, r.length, 0.9985);

  const lpL = new Biquad("lowpass", sampleRate).set("lowpass", 500, 0.7);
  const lpR = new Biquad("lowpass", sampleRate).set("lowpass", 500, 0.7);
  lpL.processInPlace(l); lpR.processInPlace(r);

  const swL = control(rng.fork("sl"), 0.07, 0.012);
  const swR = control(rng.fork("sr"), 0.065, 0.012);
  const g = dbToGain(gainDb);
  let aL = 1, aR = 1;
  const block = Math.round(0.02 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      // Deep, slow swells: storm pressure is the slowest element in the scene.
      aL = 0.35 + 0.9 * (0.5 + swL(dt) * 0.5);
      aR = 0.35 + 0.9 * (0.5 + swR(dt) * 0.5);
    }
    l[i] = l[i] * g * aL * 2.2;
    r[i] = r[i] * g * aR * 2.2;
  }
  return out;
}

/** Tyre/road bed: broadband rolling noise with a wandering colour. */
export function tyreRoadBed(durationSec, sampleRate, seed = 0, { gainDb = -24 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const wL = control(rng.fork("wl"), 0.7, 0.04);
  const wR = control(rng.fork("wr"), 0.72, 0.04);
  const speedL = control(rng.fork("sl"), 0.12, 0.02);
  const speedR = control(rng.fork("sr"), 0.13, 0.02);

  const g = dbToGain(gainDb);
  let sL = 0, sR = 0, cL = 0.05, cR = 0.05, aL = 1, aR = 1;
  const block = Math.round(0.015 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      // Road noise sits low-mid; the colour shifts with surface, not with tempo.
      const fL = 700 + 900 * (0.5 + wL(dt) * 0.5);
      const fR = 720 + 880 * (0.5 + wR(dt) * 0.5);
      cL = 1 - Math.exp((-TAU * fL) / sampleRate);
      cR = 1 - Math.exp((-TAU * fR) / sampleRate);
      aL = 0.85 + 0.3 * (0.5 + speedL(dt) * 0.5);
      aR = 0.85 + 0.3 * (0.5 + speedR(dt) * 0.5);
    }
    sL += cL * (l[i] - sL);
    sR += cR * (r[i] - sR);
    l[i] = sL * g * aL * 2.4;
    r[i] = sR * g * aR * 2.4;
  }
  return out;
}

/** Wind through a partly open car window: narrow, resonant, speed-dependent. */
export function windowWindBed(durationSec, sampleRate, seed = 0, { gainDb = -29 } = {}) {
  const out = makeStereo(durationSec, sampleRate);
  const rng = new Rng(seed);
  const l = out.channels[0], r = out.channels[1];
  pink(l, rng.fork("l"));
  pink(r, rng.fork("r"));

  const wL = control(rng.fork("wl"), 0.55, 0.05);
  const wR = control(rng.fork("wr"), 0.5, 0.05);

  const g = dbToGain(gainDb);
  // Resonant band: that is what makes wind read as passing an aperture.
  let lowL = 0, bandL = 0, lowR = 0, bandR = 0;
  let fL = 0.05, fR = 0.05;
  const damp = 0.55;
  let aL = 1, aR = 1;
  const block = Math.round(0.015 * sampleRate);
  for (let i = 0; i < l.length; i++) {
    if (i % block === 0) {
      const dt = block / sampleRate;
      const cL = 520 + 900 * (0.5 + wL(dt) * 0.5);
      const cR = 540 + 880 * (0.5 + wR(dt) * 0.5);
      fL = 2 * Math.sin((Math.PI * Math.min(cL, sampleRate * 0.45)) / sampleRate);
      fR = 2 * Math.sin((Math.PI * Math.min(cR, sampleRate * 0.45)) / sampleRate);
      aL = 0.7 + 0.6 * (0.5 + wL(0.0001) * 0.5);
      aR = 0.7 + 0.6 * (0.5 + wR(0.0001) * 0.5);
    }
    lowL += fL * bandL;
    const hiL = l[i] * 0.04 - lowL - damp * bandL;
    bandL += fL * hiL;

    lowR += fR * bandR;
    const hiR = r[i] * 0.04 - lowR - damp * bandR;
    bandR += fR * hiR;

    l[i] = bandL * g * aL * 4;
    r[i] = bandR * g * aR * 4;
  }
  return out;
}

/**
 * Register of bed generators.
 *
 * Keys are the names used by source bindings. A binding that names a generator
 * which does not exist here is a hard error at bind time, not a silent silence.
 */

/**
 * Apply the post-processing every bed needs, in one place.
 *
 * Beds are written by many small generators; centralising DC removal here means a
 * new generator cannot forget it. Brown-noise beds integrate a random walk and
 * therefore carry a real DC component, which costs headroom and can click.
 */
function cleanBed(buf) {
  for (const ch of buf.channels) {
    let mean = 0;
    for (let i = 0; i < ch.length; i++) mean += ch[i];
    mean /= ch.length;
    if (mean !== 0) for (let i = 0; i < ch.length; i++) ch[i] -= mean;
  }
  return buf;
}

export const BED_MATERIALS = {
  room_tone: (d, sr, seed, o) => cleanBed(roomToneBed(d, sr, seed, o)),
  foliage: (d, sr, seed, o) => cleanBed(foliageBed(d, sr, seed, o)),
  canopy: (d, sr, seed, o) => cleanBed(canopyBed(d, sr, seed, o)),
  night_air: (d, sr, seed, o) => cleanBed(nightAirBed(d, sr, seed, o)),
  cabin: (d, sr, seed, o) => cleanBed(cabinBed(d, sr, seed, o)),
  rain_surface: (d, sr, seed, o) => cleanBed(rainSurfaceBed(d, sr, seed, o)),
  rain_glass: (d, sr, seed, o) => cleanBed(rainGlassBed(d, sr, seed, o)),
  storm_wind: (d, sr, seed, o) => cleanBed(stormWindBed(d, sr, seed, o)),
  tyre_road: (d, sr, seed, o) => cleanBed(tyreRoadBed(d, sr, seed, o)),
  window_wind: (d, sr, seed, o) => cleanBed(windowWindBed(d, sr, seed, o)),
};
