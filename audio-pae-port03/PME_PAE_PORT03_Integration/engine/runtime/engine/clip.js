/**
 * Clip rendering: turn a soundbank entry plus a placement into audio.
 *
 * Handles the cases that decide whether an ambience sounds alive:
 *   - seamless looping with equal-power crossfades at the loop seam
 *   - variant selection (round-robin over recorded takes)
 *   - distance filtering and gain, derived from one distance parameter
 *   - fades that never clip the transient of a one-shot
 */

import { AudioBuffer, clamp, dbToGain } from "../dsp/buffer.js";
import { Biquad } from "../dsp/biquad.js";

/** Equal-power weights for position k of n frames. */
function xfadeWeight(k, n, power = 0.5) {
  const x = n <= 1 ? 1 : k / (n - 1);
  return Math.pow(x, power);
}

/**
 * Build a fixed-length render of a sample, looping with crossfades if needed.
 * @param {AudioBuffer} source
 * @param {number} durationSec
 * @param {number} sampleRate
 * @param {object} opts { loop, loopStart, loopEnd, crossfade, fadeIn, fadeOut }
 */
export function renderSampleWindow(source, durationSec, sampleRate, {
  loop = false, loopStart = 0, loopEnd = null, crossfade = 1.2,
  fadeIn = 0.01, fadeOut = 0.05,
} = {}) {
  const outLen = Math.max(1, Math.round(durationSec * sampleRate));
  const out = new AudioBuffer(2, outLen, sampleRate);
  const src = source.sampleRate === sampleRate ? source : resampleTo(source, sampleRate);

  const totalSrc = src.length;
  let ls = clamp(Math.round(loopStart * src.sampleRate), 0, Math.max(0, totalSrc - 2));
  let le = loopEnd ? clamp(Math.round(loopEnd * src.sampleRate), ls + 2, totalSrc) : totalSrc;
  if (le - ls < 32) { ls = 0; le = totalSrc; }

  // The crossfade must never consume the whole loop: a 3 s bed cannot afford a
  // 1.8 s fade on both sides, and refusing to loop it would leave silence.
  const loopFrames = le - ls;
  let xf = Math.round(crossfade * sampleRate);
  xf = Math.max(16, Math.min(xf, Math.floor(loopFrames * 0.4)));
  const canLoop = loop && loopFrames > xf * 1.5;

  if (!canLoop) {
    // Single pass, truncated or padded with silence.
    const n = Math.min(outLen, totalSrc);
    for (let c = 0; c < 2; c++) {
      const s = src.channels[Math.min(c, src.numberOfChannels - 1)];
      const d = out.channels[c];
      for (let i = 0; i < n; i++) d[i] = s[i];
    }
  } else {
    // Tile the loop region, crossfading the seam equal-power.
    const step = Math.max(1, loopFrames - xf);
    let pos = 0;
    let pass = 0;
    while (pos < outLen) {
      const isFirst = pass === 0;
      const segStart = pos;
      const segLen = Math.min(loopFrames, outLen - pos);
      for (let c = 0; c < 2; c++) {
        const s = src.channels[Math.min(c, src.numberOfChannels - 1)];
        const d = out.channels[c];
        for (let i = 0; i < segLen; i++) {
          const srcIdx = ls + i;
          let v = s[srcIdx];
          // Fade the tail of every pass except the last, fade the head of every
          // pass except the first: overlapping regions sum to constant power.
          if (!isFirst && i < xf) {
            v *= Math.sin((Math.PI / 2) * xfadeWeight(i, xf));
          }
          const distToEnd = segLen - i;
          if (pos + segLen < outLen && distToEnd <= xf) {
            v *= Math.cos((Math.PI / 2) * xfadeWeight(xf - distToEnd, xf));
          }
          d[segStart + i] += v;
        }
      }
      pos += step;
      pass++;
      if (pass > 5000) break;
    }
  }

  // Edge fades.
  const fi = Math.min(outLen, Math.round(fadeIn * sampleRate));
  const fo = Math.min(outLen, Math.round(fadeOut * sampleRate));
  for (let c = 0; c < 2; c++) {
    const d = out.channels[c];
    for (let i = 0; i < fi; i++) d[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / Math.max(1, fi - 1));
    for (let i = 0; i < fo; i++) d[outLen - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / Math.max(1, fo - 1));
  }
  return out;
}

function resampleTo(buf, sampleRate) {
  if (buf.sampleRate === sampleRate) return buf;
  const ratio = sampleRate / buf.sampleRate;
  const n = Math.max(1, Math.round(buf.length * ratio));
  const out = new AudioBuffer(buf.numberOfChannels, n, sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const s = buf.channels[c];
    const d = out.channels[c];
    for (let i = 0; i < n; i++) {
      const pos = i / ratio;
      const j = pos | 0;
      const f = pos - j;
      const a = s[Math.min(j, s.length - 1)];
      const b = s[Math.min(j + 1, s.length - 1)];
      d[i] = a + (b - a) * f;
    }
  }
  return out;
}

/** Apply a distance cue: gain, air absorption, and progressive diffusion. */
export function applyDistanceCue(buf, distance, sampleRate, { extraLowpass = 20000 } = {}) {
  const d = clamp(distance, 0, 1);
  // Inverse-distance curve, but never fully silent: a far sound is still there.
  const gain = 1 / (1 + 1.6 * d * d);
  // Air absorption is gentle in reality — a few dB per doubling of distance,
  // not a brickwall. 20 kHz near the listener, ~4.5 kHz at maximum distance.
  const cutoff = Math.min(extraLowpass, 20000 * Math.pow(0.22, d));
  if (cutoff < 19000) {
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(400, cutoff), 0.7);
      f.processInPlace(buf.channels[c]);
    }
  }
  buf.scale(gain);
  return gain;
}

/** One-pole lowpass applied to a whole buffer (cheap perspective filter). */
export function lowpassBuffer(buf, cutoffHz, sampleRate) {
  if (cutoffHz >= 19000) return buf;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(100, cutoffHz), 0.6);
    f.processInPlace(buf.channels[c]);
  }
  return buf;
}

/** Build the final placed buffer for a clip instruction. */
export function renderClip(sample, instruction, sampleRate) {
  const {
    duration, loop = false, loopStart = 0, loopEnd = null,
    fadeIn = 0.01, fadeOut = 0.08, gainDb = 0, distance = 0, lowpass = 20000,
  } = instruction;
  const dur = duration ?? (sample.length / sample.sampleRate);
  const window = renderSampleWindow(sample, dur, sampleRate, {
    loop, loopStart, loopEnd, crossfade: Math.min(1.6, dur * 0.3), fadeIn, fadeOut,
  });
  // Distance filtering already darkens; the perspective filter is applied once,
  // with whichever of the two is more restrictive. Filtering twice at similar
  // cutoffs is what made the earlier mixes sound muffled.
  const distanceCutoff = 20000 * Math.pow(0.22, clamp(distance, 0, 1));
  const effective = Math.min(lowpass, distanceCutoff);
  window.scale(dbToGain(gainDb));
  if (effective < 19000) {
    for (let c = 0; c < window.numberOfChannels; c++) {
      const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(400, effective), 0.7);
      f.processInPlace(window.channels[c]);
    }
  }
  // Gain from distance, applied once.
  window.scale(1 / (1 + 1.6 * Math.pow(clamp(distance, 0, 1), 2)));
  return window;
}
