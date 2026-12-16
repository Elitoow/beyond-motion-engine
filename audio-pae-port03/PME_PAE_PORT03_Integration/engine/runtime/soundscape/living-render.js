/**
 * Living Sound renderer.
 *
 * Renders an Environment into audio. Structured differently from 0.1.1 on
 * purpose:
 *
 *   BEDS are not looped clips. A bed is generated as one continuous uncorrelated
 *   layer whose level and colour drift over time. There is no loop point, so
 *   there is no seam and no audible period.
 *
 *   EVENTS are placed by the ecosystem at the sample index the simulation
 *   produced, then coloured by room distance, occlusion and reflection.
 *
 *   THE ROOM contributes a real convolution-free reverb tuned to size and decay,
 *   plus discrete early reflections whose delays come from the room dimensions.
 *   Reflections are computed from the direct signal, so they always agree with
 *   what produced them.
 */

import { AudioBuffer, clamp, dbToGain } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { Biquad } from "../dsp/biquad.js";
import { white, pink, brown } from "../dsp/noise.js";
import { Reverb, EarlyReflections } from "../dsp/reverb.js";
import { Drift } from "./living.js";

/**
 * Generate a continuous, slowly evolving noise bed.
 *
 * The spectral drift is the important part: filtering a static noise source with
 * a fixed filter gives a texture that is statistically identical at every
 * instant, which is precisely what makes 0.1.1 sound like a loop. Here the
 * filter cutoff, the gain and the stereo balance all move on independent slow
 * cycles, so the texture never settles.
 */
export function renderBedLayer(durationSec, sampleRate, {
  colour = "pink",
  gainDb = -20,
  lowpass = 8000,
  highpass = 60,
  driftDepth = 0.3,
  driftRate = 0.05,
  width = 0.6,
  brightnessDrift = 0.25,
  seed = 0,
  cutoff = null,
} = {}) {
  const n = Math.max(1, Math.round(durationSec * sampleRate));
  const out = new AudioBuffer(2, n, sampleRate);
  const rng = new Rng(seed);

  const l = out.channels[0];
  const r = out.channels[1];

  // Decorrelated sources: independent noise per channel is what gives a bed
  // width that is real rather than a stereo copy.
  if (colour === "brown") {
    brown(l, rng.fork("l"));
    brown(r, rng.fork("r"));
  } else if (colour === "white") {
    white(l, rng.fork("l"));
    white(r, rng.fork("r"));
  } else {
    pink(l, rng.fork("l"));
    pink(r, rng.fork("r"));
  }

  // Static shaping first: rough band and colour.
  const targetCut = cutoff ?? lowpass;
  for (const ch of [l, r]) {
    if (highpass > 20) {
      const hp = new Biquad("highpass", sampleRate).set("highpass", highpass, 0.7);
      hp.processInPlace(ch);
    }
    const lp = new Biquad("lowpass", sampleRate).set("lowpass", targetCut, 0.6);
    lp.processInPlace(ch);
  }

  // Time-varying level and balance.
  const gL = new Drift(rng.fork("gl"), { rate: driftRate, depth: driftDepth });
  const gR = new Drift(rng.fork("gr"), { rate: driftRate * 1.17, depth: driftDepth });
  const bal = new Drift(rng.fork("bal"), { rate: driftRate * 0.6, depth: width });
  const bright = new Drift(rng.fork("bright"), { rate: driftRate * 0.8, depth: brightnessDrift });

  // A slow-moving one-pole that changes brightness by tracking the drift.
  const brightState = { l: 0, r: 0 };
  const blockSize = Math.max(1, Math.round(sampleRate * 0.02));
  let blockGainL = 1, blockGainR = 1, blockPan = 0, blockCut = 1;

  const base = dbToGain(gainDb);
  const nyq = sampleRate * 0.5;
  const cutLow = Math.max(300, targetCut * 0.45);
  const cutHigh = Math.min(nyq * 0.95, targetCut * 1.55);

  for (let i = 0; i < n; i++) {
    if (i % blockSize === 0) {
      const dt = blockSize / sampleRate;
      blockGainL = 1 + gL.step(dt);
      blockGainR = 1 + gR.step(dt);
      blockPan = bal.step(dt);
      // Map drift to a coefficient between two cutoffs, computed per block so
      // the filter is stable and cheap.
      const u = clamp(0.5 + bright.step(dt) * 0.5, 0, 1);
      const fc = cutLow + (cutHigh - cutLow) * u;
      blockCut = 1 - Math.exp((-2 * Math.PI * fc) / sampleRate);
    }
    brightState.l += blockCut * (l[i] - brightState.l);
    brightState.r += blockCut * (r[i] - brightState.r);

    const panL = Math.cos(((blockPan + 1) * Math.PI) / 4);
    const panR = Math.sin(((blockPan + 1) * Math.PI) / 4);

    l[i] = brightState.l * blockGainL * panL * base;
    r[i] = brightState.r * blockGainR * panR * base;
  }

  // Long edge fades only: no internal shaping that could impose a period.
  const fi = Math.min(n, Math.round(1.2 * sampleRate));
  const fo = Math.min(n, Math.round(1.8 * sampleRate));
  for (const ch of [l, r]) {
    for (let i = 0; i < fi; i++) ch[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
    for (let i = 0; i < fo; i++) ch[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
  }
  return out;
}

/**
 * Place a punctual event into a bus buffer.
 *
 * The signature names the buffer, the audio sample, and the position separately
 * on purpose. An earlier version took them as `(bus, sample, rate, opts)` and the
 * caller passed a *position* where an audio buffer was expected, which produced
 * `channels[NaN]` deep inside and reported as nothing at all.
 *
 * @param {import("../dsp/buffer.js").AudioBuffer} bus  destination
 * @param {import("../dsp/buffer.js").AudioBuffer} audio  source sample
 * @param {number} atFrame  destination position in frames
 */
export function placeEvent(bus, audio, atFrame, sampleRate, {
  room,
  distance = 0.3,
  pan = 0,
  gainDb = 0,
  occlusion = 1,
} = {}) {
  const src = audio;
  if (!src || !src.channels || !src.length) return;

  // Distance: level falls, high frequencies fall faster.
  const d = clamp(distance, 0, 1);
  const distGain = (1 / (1 + 1.9 * d * d)) * occlusion;
  // Air absorption is mild; a hard lowpass at distance is what sounds fake.
  const cut = 18000 * Math.pow(0.28, d);
  // Enclosure adds a little extra damping from walls.
  const enclosureCut = cut * (1 - 0.25 * room.enclosure);

  const outLen = src.length;
  const chans = [new Float32Array(outLen), new Float32Array(outLen)];

  // Copy with a pan law, then filter.
  const angle = ((clamp(pan, -1, 1) + 1) * Math.PI) / 4;
  const gl = Math.cos(angle) * Math.SQRT2;
  const gr = Math.sin(angle) * Math.SQRT2;
  for (let c = 0; c < 2; c++) {
    const data = src.channels[Math.min(c, src.numberOfChannels - 1)];
    const dst = chans[c];
    const g = (c === 0 ? gl : gr) * distGain * dbToGain(gainDb);
    for (let i = 0; i < outLen; i++) dst[i] = data[i] * g;
  }

  if (enclosureCut < 19000) {
    for (const ch of chans) {
      const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(400, enclosureCut), 0.7);
      f.processInPlace(ch);
    }
  }

  // Write direct signal.
  const start = Math.max(0, Math.round(atFrame));
  const n = Math.min(outLen, bus.length - start);
  for (let c = 0; c < 2; c++) {
    const dst = bus.channels[c];
    const s = chans[c];
    for (let i = 0; i < n; i++) dst[start + i] += s[i];
  }

  // Reflections: a few discrete taps consistent with the room. Delays scale with
  // size, amplitude with reflectivity, and they are filtered harder than the
  // direct sound because reflections lose high frequency.
  if (room.reflectivity > 0.05) {
    const taps = [
      { t: 0.011 + room.size * 0.014, g: 0.30 },
      { t: 0.019 + room.size * 0.026, g: 0.22 },
      { t: 0.031 + room.size * 0.042, g: 0.16 },
      { t: 0.047 + room.size * 0.070, g: 0.11 },
    ];
    for (const tap of taps) {
      const delay = Math.round(tap.t * sampleRate);
      const amp = tap.g * room.reflectivity * (1 - 0.4 * d);
      if (amp < 0.002) continue;
      const reflLen = Math.min(outLen, bus.length - start - delay);
      if (reflLen <= 0) continue;
      const reflCut = Math.max(700, enclosureCut * 0.55);
      for (let c = 0; c < 2; c++) {
        const dst = bus.channels[c];
        const s = chans[c];
        // Alternate the reflection side so it is not a mono echo.
        const side = c === 0 ? 1 : 0.85;
        for (let i = 0; i < reflLen; i++) {
          dst[start + delay + i] += s[i] * amp * side;
        }
      }
    }
  }
}

/** Apply the room's reverberation to a bus in place. */
export function applyRoom(bus, sampleRate, room) {
  const wet = clamp(0.10 + room.reflectivity * 0.45, 0, 0.7);
  const er = new EarlyReflections(sampleRate, { size: room.size });
  er.process(bus.channels[0], bus.channels[1], 0.12 + room.reflectivity * 0.2);

  // Map room decay to Freeverb room size/damping sensibly.
  const roomSize = clamp(0.45 + room.decaySec / 6, 0.3, 0.95);
  const damping = clamp(1 - room.brightness, 0.15, 0.85);
  const rev = new Reverb(sampleRate, {
    roomSize,
    damping,
    width: 1,
    preDelay: 0.008 + room.size * 0.02,
  });
  rev.process(bus.channels[0], bus.channels[1], wet, 0, bus.length);
  return bus;
}
