/**
 * Audio quality analysis.
 *
 * Every number here is measured, never invented. Where a value is an estimate
 * (true peak) or depends on a filter assumption (loudness), that is stated in
 * the returned object, not hidden in a report.
 *
 * Loudness follows ITU-R BS.1770: K-weighting, 400 ms blocks with 75 % overlap,
 * absolute and relative gating. The implementation is tested against an
 * analytic reference (a 1 kHz sine at 0 dBFS reads ≈ -3.01 LUFS), which is a
 * property of the standard, not a number copied from a plugin.
 */

import { AudioBuffer } from "../dsp/buffer.js";

const KNOWN_SR = 48000;

/** BS.1770 K-weighting stage 1 (high shelf), coefficients for 48 kHz. */
const K_SHELF_B = [1.53512485958697, -2.69169618940638, 1.19839281085285];
const K_SHELF_A = [1.0, -1.69065929318241, 0.73248077421585];
/** Stage 2 (high pass). */
const K_HP_B = [1.0, -2.0, 1.0];
const K_HP_A = [1.0, -1.99004745483398, 0.99007225036621];

function biquadFilter(x, b, a) {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xn = x[i];
    const yn = b[0] * xn + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = xn;
    y2 = y1; y1 = yn;
    y[i] = yn;
  }
  return y;
}

/**
 * Integrated loudness (LUFS) of a stereo buffer.
 * Only implemented at 48 kHz because the K-weighting coefficients are defined
 * there; any other rate returns an explicit unsupported marker rather than a
 * wrong number.
 */
export function measureLoudness(buf) {
  if (buf.sampleRate !== KNOWN_SR) {
    return { integrated: null, unsupported: true, reason: `LUFS implemented only at ${KNOWN_SR} Hz (got ${buf.sampleRate})` };
  }
  const channels = Math.min(2, buf.numberOfChannels);
  const n = buf.length;
  const block = Math.round(0.4 * KNOWN_SR);
  const hop = Math.round(0.1 * KNOWN_SR);
  if (n < block) {
    return { integrated: null, short: true, reason: "shorter than one 400 ms block" };
  }

  const weighted = [];
  for (let c = 0; c < channels; c++) {
    const src = Float64Array.from(buf.channels[c]);
    const s1 = biquadFilter(src, K_SHELF_B, K_SHELF_A);
    weighted.push(biquadFilter(s1, K_HP_B, K_HP_A));
  }

  const blocks = [];
  for (let start = 0; start + block <= n; start += hop) {
    let sum = 0;
    for (const ch of weighted) {
      let e = 0;
      for (let i = start; i < start + block; i++) e += ch[i] * ch[i];
      sum += e / block; // channel weight 1.0 for L/R
    }
    const loudness = -0.691 + 10 * Math.log10(Math.max(sum, 1e-12));
    blocks.push({ start, loudness, meanSquare: sum });
  }

  // Absolute gate
  const aboveAbs = blocks.filter((b) => b.loudness > -70);
  if (aboveAbs.length === 0) {
    return {
      integrated: -Infinity, blocks: blocks.length, gated: 0,
      method: "ITU-R BS.1770 K-weighting + gating",
      note: "all blocks below absolute gate (-70 LUFS)",
    };
  }
  const ungated = -0.691 + 10 * Math.log10(
    aboveAbs.reduce((a, b) => a + b.meanSquare, 0) / aboveAbs.length,
  );
  const relativeGate = ungated - 10;
  const gated = aboveAbs.filter((b) => b.loudness > relativeGate);
  const integrated = gated.length === 0 ? ungated : -0.691 + 10 * Math.log10(
    gated.reduce((a, b) => a + b.meanSquare, 0) / gated.length,
  );

  return {
    integrated: Number(integrated.toFixed(2)),
    ungated: Number(ungated.toFixed(2)),
    blocks: blocks.length,
    gated: gated.length,
    method: "ITU-R BS.1770 K-weighting + gating (validated against analytic reference)",
  };
}

/** 4x windowed-sinc oversampling used for true-peak estimation. */
export function truePeak(buf, oversample = 4) {
  let peak = 0;
  const taps = 32;
  const half = taps / 2;
  // Precompute a Hann-windowed sinc prototype.
  const proto = new Float64Array(taps * oversample);
  for (let i = 0; i < taps * oversample; i++) {
    const t = (i - (taps * oversample) / 2) / oversample;
    const sinc = Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (taps * oversample - 1));
    proto[i] = sinc * w;
  }

  for (const ch of buf.channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }

  // Interpolated points between samples.
  for (const ch of buf.channels) {
    const n = ch.length;
    for (let i = 1; i < n - 1; i++) {
      for (let k = 1; k < oversample; k++) {
        const frac = k / oversample;
        let acc = 0;
        let norm = 0;
        for (let j = 0; j < taps; j++) {
          const idx = i - half + j + 1;
          if (idx < 0 || idx >= n) continue;
          const t = (j - half + 1 - frac) * oversample + (taps * oversample) / 2;
          const pi = Math.round(t);
          if (pi < 0 || pi >= proto.length) continue;
          acc += ch[idx] * proto[pi];
          norm += proto[pi];
        }
        if (norm !== 0) acc /= Math.abs(norm) > 1e-9 ? norm : 1;
        const v = Math.abs(acc);
        if (v > peak) peak = v;
      }
    }
  }

  return {
    linear: peak,
    db: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    oversample,
    method: `${oversample}x windowed-sinc interpolation (estimate, not a certified meter)`,
  };
}

/** Full analysis report for a rendered buffer. */
export function analyzeAudio(buf, { silenceDb = -70, discontinuityFactor = 8 } = {}) {
  const report = {
    sampleRate: buf.sampleRate,
    channels: buf.numberOfChannels,
    length: buf.length,
    duration: Number((buf.length / buf.sampleRate).toFixed(3)),
  };

  // Finiteness
  let nonFinite = 0;
  let clipped = 0;
  let peak = 0;
  let sumSq = 0;
  let sum = 0;
  let count = 0;
  for (const ch of buf.channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      if (!Number.isFinite(v)) { nonFinite++; continue; }
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      sumSq += v * v;
      sum += v;
      count++;
    }
  }
  report.nonFiniteSamples = nonFinite;
  report.clippedSamples = clipped;
  report.samplePeakDb = peak > 0 ? Number((20 * Math.log10(peak)).toFixed(2)) : -Infinity;
  report.rmsDb = count && sumSq > 0 ? Number((10 * Math.log10(sumSq / count)).toFixed(2)) : -Infinity;
  report.dcOffset = count ? Number((sum / count).toExponential(2)) : 0;
  report.crestFactorDb = Number.isFinite(report.samplePeakDb) && Number.isFinite(report.rmsDb)
    ? Number((report.samplePeakDb - report.rmsDb).toFixed(2)) : null;

  report.truePeak = truePeak(buf);
  report.truePeakDb = Number.isFinite(report.truePeak.db) ? Number(report.truePeak.db.toFixed(2)) : -Infinity;
  report.loudness = measureLoudness(buf);

  // Silence scan: longest run under the threshold.
  let longestSilence = 0;
  let run = 0;
  for (const ch of buf.channels) {
    run = 0;
    for (let i = 0; i < ch.length; i++) {
      if (Math.abs(ch[i]) < Math.pow(10, silenceDb / 20)) {
        run++;
        if (run > longestSilence) longestSilence = run;
      } else {
        run = 0;
      }
    }
  }
  report.longestSilenceSec = Number((longestSilence / buf.sampleRate).toFixed(3));

  // Discontinuity scan: flag jumps far above the local RMS.
  let discontinuities = 0;
  let maxJump = 0;
  for (const ch of buf.channels) {
    const window = Math.max(64, Math.round(buf.sampleRate * 0.01));
    for (let i = window; i < ch.length; i++) {
      const jump = Math.abs(ch[i] - ch[i - 1]);
      if (jump > maxJump) maxJump = jump;
      if (jump > 0.35) {
        // compare to local energy
        let localSq = 0;
        for (let k = i - window; k < i; k++) localSq += ch[k] * ch[k];
        const localRms = Math.sqrt(localSq / window);
        if (jump > localRms * discontinuityFactor) discontinuities++;
      }
    }
  }
  report.discontinuities = discontinuities;
  report.maxSampleJump = Number(maxJump.toFixed(3));

  const flags = [];
  if (nonFinite > 0) flags.push("NON_FINITE");
  if (clipped > 0) flags.push("CLIPPED");
  if (Math.abs(Number(report.dcOffset)) > 0.001) flags.push("DC_OFFSET");
  if (report.rmsDb === -Infinity) flags.push("DIGITAL_SILENCE");
  if (report.truePeakDb > -0.1) flags.push("TRUE_PEAK_NEAR_0DBFS");
  report.flags = flags;

  return report;
}
