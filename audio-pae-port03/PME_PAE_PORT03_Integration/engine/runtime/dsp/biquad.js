/**
 * Biquad filters (RBJ Audio EQ Cookbook).
 *
 * Direct Form I with double precision state — the workhorse of the synth
 * and mixer. Stereo processing uses two independent filter instances.
 */

const TWO_PI = Math.PI * 2;

export class Biquad {
  constructor(type = "lowpass", sampleRate = 44100) {
    this.type = type;
    this.sampleRate = sampleRate;
    this.b0 = 1; this.b1 = 0; this.b2 = 0;
    this.a1 = 0; this.a2 = 0;
    this.x1 = 0; this.x2 = 0;
    this.y1 = 0; this.y2 = 0;
    this.set(type, 1000, 0.707);
  }

  reset() {
    this.x1 = this.x2 = this.y1 = this.y2 = 0;
  }

  /** Configure the filter. */
  set(type, freq, q = 0.707, gainDb = 0) {
    this.type = type;
    const sr = this.sampleRate;
    const nyq = sr * 0.5;
    const f = Math.max(1, Math.min(nyq * 0.999, freq));
    const w0 = (TWO_PI * f) / sr;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const qq = Math.max(0.0001, q);
    const alpha = sinw / (2 * qq);
    const A = Math.pow(10, gainDb / 40);

    let b0, b1, b2, a0, a1, a2;

    switch (type) {
      case "lowpass":
        b0 = (1 - cosw) / 2; b1 = 1 - cosw; b2 = (1 - cosw) / 2;
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      case "highpass":
        b0 = (1 + cosw) / 2; b1 = -(1 + cosw); b2 = (1 + cosw) / 2;
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      case "bandpass": // constant skirt gain, peak gain = Q
        b0 = sinw / 2; b1 = 0; b2 = -(sinw / 2);
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      case "notch":
        b0 = 1; b1 = -2 * cosw; b2 = 1;
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      case "allpass":
        b0 = 1 - alpha; b1 = -2 * cosw; b2 = 1 + alpha;
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      case "peaking":
        b0 = 1 + alpha * A; b1 = -2 * cosw; b2 = 1 - alpha * A;
        a0 = 1 + alpha / A; a1 = -2 * cosw; a2 = 1 - alpha / A;
        break;
      case "lowshelf": {
        const sq = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cosw + sq);
        b1 = 2 * A * (A - 1 - (A + 1) * cosw);
        b2 = A * (A + 1 - (A - 1) * cosw - sq);
        a0 = A + 1 + (A - 1) * cosw + sq;
        a1 = -2 * (A - 1 + (A + 1) * cosw);
        a2 = A + 1 + (A - 1) * cosw - sq;
        break;
      }
      case "highshelf": {
        const sq = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cosw + sq);
        b1 = -2 * A * (A - 1 + (A + 1) * cosw);
        b2 = A * (A + 1 + (A - 1) * cosw - sq);
        a0 = A + 1 - (A - 1) * cosw + sq;
        a1 = 2 * (A - 1 - (A + 1) * cosw);
        a2 = A + 1 - (A - 1) * cosw - sq;
        break;
      }
      case "lowpass12": // 2-pole butterworth-style alias for convenience
        b0 = (1 - cosw) / 2; b1 = 1 - cosw; b2 = (1 - cosw) / 2;
        a0 = 1 + alpha; a1 = -2 * cosw; a2 = 1 - alpha;
        break;
      default:
        throw new RangeError(`Unknown biquad type: ${type}`);
    }

    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
    return this;
  }

  processSample(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }

  processInPlace(data, start = 0, end = data.length) {
    const { b0, b1, b2, a1, a2 } = this;
    let x1 = this.x1, x2 = this.x2, y1 = this.y1, y2 = this.y2;
    for (let i = start; i < end; i++) {
      const x = data[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x;
      y2 = y1; y1 = y;
      data[i] = y;
    }
    this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2;
    return data;
  }
}

/** Convenience: filter a whole AudioBuffer (all channels) in place. */
export function filterBuffer(buf, type, freq, q = 0.707, gainDb = 0) {
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const f = new Biquad(type, buf.sampleRate).set(type, freq, q, gainDb);
    f.processInPlace(buf.channels[c]);
  }
  return buf;
}

/**
 * Cascaded one-pole lowpass — cheap smoothing for modulation signals
 * (preventing zipper noise) where a biquad would be overkill.
 */
export class OnePole {
  constructor(sampleRate, cutoffHz) {
    this.sampleRate = sampleRate;
    this.y = 0;
    this.setCutoff(cutoffHz);
  }

  setCutoff(hz) {
    const x = Math.exp((-2 * Math.PI * Math.max(1, hz)) / this.sampleRate);
    this.a = 1 - x;
    return this;
  }

  process(x) {
    this.y += this.a * (x - this.y);
    return this.y;
  }
}
