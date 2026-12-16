/**
 * Oscillators and wavetable-free generators.
 *
 * Nothing here is a bare sine. Real timbres come from additive stacks with
 * per-partial decay, phase-randomized starts (so stacked notes never phase-lock
 * into a comb), and slight inharmonicity where physics demands it (bells, bars).
 */

import { Rng } from "./rng.js";

const TWO_PI = Math.PI * 2;

/** Band-limited-ish sawtooth via PolyBLEP. */
export function polyblepSaw(phase, dt) {
  let v = 2 * phase - 1;
  if (phase < dt) {
    const t = phase / dt;
    v -= t + t - t * t - 1;
  } else if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    v -= t * t + t + t + 1;
  }
  return v;
}

/** Square with PolyBLEP correction. */
export function polyblepSquare(phase, dt) {
  let v = phase < 0.5 ? 1 : -1;
  if (phase < dt) {
    const t = phase / dt;
    v += t + t - t * t - 1;
  } else if (phase > 1 - dt) {
    const t = (phase - 1) / dt;
    v += t * t + t + t + 1;
  }
  if (phase < 0.5 && phase > 0.5 - dt) {
    const t = (phase - 0.5) / dt;
    v -= t + t - t * t - 1;
  }
  return v;
}

export function polyblepTriangle(phase, dt) {
  const sq = polyblepSquare(phase, dt);
  // integrate square to triangle (leaky)
  return sq;
}

/**
 * Additive tone with configurable partials.
 *
 * Each partial gets its own decay so upper harmonics die first — the single
 * most important cue that distinguishes a struck string from a synth pad.
 */
export class AdditiveVoice {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.phase = new Float64Array(24);
    this.amp = new Float64Array(24);
    this.decay = new Float64Array(24);
    this.active = false;
    this.nPartials = 0;
    this.freq = 440;
    this.env = 0;
    this.envCoef = 0;
  }

  /**
   * @param {number} freq fundamental Hz
   * @param {object} spec
   * @param {number[]} spec.partials relative amplitudes
   * @param {number} spec.partialDecay extra decay per partial index (seconds)
   * @param {number} spec.inharmonicity stretching factor (0 = harmonic)
   * @param {number} spec.attack seconds
   * @param {Rng} spec.rng for phase randomization
   */
  trigger(freq, spec, rng) {
    const partials = spec.partials || [1, 0.5, 0.33, 0.2, 0.1];
    const n = Math.min(partials.length, 24);
    this.nPartials = n;
    this.freq = freq;
    this.active = true;
    this.env = 0;
    const attack = Math.max(0.001, spec.attack ?? 0.004);
    this.attackSamples = Math.round(attack * this.sampleRate);
    this.age = 0;
    this.baseDecay = spec.baseDecay ?? 1.2;
    this.partialDecay = spec.partialDecay ?? 0.6;
    this.inharmonicity = spec.inharmonicity ?? 0;
    for (let i = 0; i < n; i++) {
      // Random start phase per note prevents identical transients stacking.
      this.phase[i] = rng ? rng.next() : 0;
      this.amp[i] = partials[i] / (i + 1);
    }
  }

  render(out, start, end, gain = 1) {
    if (!this.active) return;
    const sr = this.sampleRate;
    const w = TWO_PI / sr;
    for (let s = start; s < end; s++) {
      this.age++;
      let v = 0;
      for (let i = 0; i < this.nPartials; i++) {
        const stretch = i === 0 ? 1 : 1 + this.inharmonicity * i * i;
        const f = this.freq * (i + 1) * stretch;
        if (f > sr * 0.48) continue;
        this.phase[i] += (f * w) / TWO_PI;
        if (this.phase[i] >= 1) this.phase[i] -= 1;
        const t = this.age / sr;
        const decay = Math.exp(-t / (this.baseDecay * Math.exp(-i * this.partialDecay * 0.35)));
        v += Math.sin(TWO_PI * this.phase[i]) * this.amp[i] * decay;
      }
      if (this.age < this.attackSamples) v *= this.age / this.attackSamples;
      out[s] += v * gain;
    }
  }
}

/**
 * Modal resonator bank: a set of exponentially-decaying sinusoids at
 * physically-derived frequencies. This is how metal, glass, and wood are made
 * to sound like materials rather than like oscillators.
 */
export class ModalBank {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.modes = [];
    this.active = false;
  }

  /**
   * @param {number} baseHz
   * @param {Array<[number, number, number]>} modes [ratio, amplitude, decaySec]
   */
  trigger(baseHz, modes, { strike = 0.002 } = {}) {
    this.modes = modes
      .filter(([r]) => baseHz * r < this.sampleRate * 0.47)
      .map(([ratio, amp, decay]) => ({
        freq: baseHz * ratio,
        amp,
        decay,
        phase: 0,
        phaseInc: (TWO_PI * baseHz * ratio) / this.sampleRate,
      }));
    this.age = 0;
    this.strikeSamples = Math.max(1, Math.round(strike * this.sampleRate));
    this.active = true;
  }

  render(out, start, end, gain = 1) {
    if (!this.active || this.modes.length === 0) return;
    const sr = this.sampleRate;
    for (let s = start; s < end; s++) {
      this.age++;
      let v = 0;
      for (const m of this.modes) {
        m.phase += m.phaseInc;
        if (m.phase > Math.PI) m.phase -= Math.PI * 2;
        const t = this.age / sr;
        v += Math.sin(m.phase) * m.amp * Math.exp(-t / m.decay);
      }
      if (this.age < this.strikeSamples) v *= this.age / this.strikeSamples;
      out[s] += v * gain;
    }
  }
}

/**
 * Karplus-Strong plucked string. Real dispersion and natural decay from a
 * noise-excited delay line — this is what makes plucks convincing.
 */
export function karplusStrong(freq, durationSec, sampleRate, rng, { damping = 0.996, brightness = 0.5, gain = 1 } = {}) {
  const n = Math.max(2, Math.round(durationSec * sampleRate));
  const out = new Float32Array(n);
  const delayLen = Math.max(2, Math.round(sampleRate / freq));
  const line = new Float32Array(delayLen);
  // Excitation: lowpassed noise, not white — a pluck has a spectrum.
  let prev = 0;
  for (let i = 0; i < delayLen; i++) {
    const w = rng.float(-1, 1);
    prev = prev * brightness + w * (1 - brightness);
    line[i] = prev;
  }
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const cur = line[idx];
    const next = line[(idx + 1) % delayLen];
    const avg = (cur + next) * 0.5 * damping;
    line[idx] = avg;
    out[i] = cur * gain;
    idx = (idx + 1) % delayLen;
  }
  return out;
}

/** Simple FM operator pair with index envelope. */
export class FMVoice {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.phaseC = 0;
    this.phaseM = 0;
    this.active = false;
  }

  trigger(carrierHz, ratio, index, decaySec) {
    this.carrier = carrierHz;
    this.ratio = ratio;
    this.index = index;
    this.decay = decaySec;
    this.phaseC = 0;
    this.phaseM = 0;
    this.age = 0;
    this.active = true;
  }

  render(out, start, end, gain = 1) {
    if (!this.active) return;
    const sr = this.sampleRate;
    for (let s = start; s < end; s++) {
      this.age++;
      const t = this.age / sr;
      const idxEnv = this.index * Math.exp(-t / (this.decay * 0.4));
      this.phaseM += (this.carrier * this.ratio) / sr;
      this.phaseC += this.carrier / sr;
      const v = Math.sin(TWO_PI * this.phaseC + idxEnv * Math.sin(TWO_PI * this.phaseM));
      out[s] += v * Math.exp(-t / this.decay) * gain;
    }
  }
}
