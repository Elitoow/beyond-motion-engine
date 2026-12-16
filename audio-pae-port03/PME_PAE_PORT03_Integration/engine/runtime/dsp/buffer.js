/**
 * Audio buffer primitives.
 *
 * Internally PAE works with planar (de-interleaved) Float32 channels, which
 * keeps per-channel DSP tight and lets the mixer write without striding.
 * Assets may be mono or stereo; the render path is always stereo.
 */

export class AudioBuffer {
  /**
   * @param {number} channels
   * @param {number} length frames
   * @param {number} sampleRate
   */
  constructor(channels, length, sampleRate) {
    if (!Number.isInteger(length) || length < 0) throw new RangeError("length must be a non-negative integer");
    if (!Number.isInteger(channels) || channels < 1) throw new RangeError("channels must be >= 1");
    if (!(sampleRate > 0)) throw new RangeError("sampleRate must be > 0");
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: channels }, () => new Float32Array(length));
  }

  static fromChannels(channels, sampleRate) {
    const n = channels.length;
    const len = n ? channels[0].length : 0;
    const buf = new AudioBuffer(n, len, sampleRate);
    for (let c = 0; c < n; c++) buf.channels[c].set(channels[c]);
    return buf;
  }

  static silent(channels, length, sampleRate) {
    return new AudioBuffer(channels, length, sampleRate);
  }

  static stereo(length, sampleRate) {
    return new AudioBuffer(2, length, sampleRate);
  }

  get duration() {
    return this.length / this.sampleRate;
  }

  getChannel(i) {
    return this.channels[i] || this.channels[0];
  }

  /** Mono downmix view (new buffer). */
  toMono() {
    if (this.numberOfChannels === 1) return this;
    const out = new AudioBuffer(1, this.length, this.sampleRate);
    const dst = out.channels[0];
    for (let c = 0; c < this.numberOfChannels; c++) {
      const src = this.channels[c];
      for (let i = 0; i < this.length; i++) dst[i] += src[i] / this.numberOfChannels;
    }
    return out;
  }

  clone() {
    const out = new AudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    for (let c = 0; c < this.numberOfChannels; c++) out.channels[c].set(this.channels[c]);
    return out;
  }

  /** Zero a frame range [start, end). */
  clear(start = 0, end = this.length) {
    for (const ch of this.channels) ch.fill(0, start, end);
  }

  /** Peak absolute sample value across all channels. */
  peak(start = 0, end = this.length) {
    let p = 0;
    for (const ch of this.channels) {
      for (let i = start; i < end; i++) {
        const v = ch[i] < 0 ? -ch[i] : ch[i];
        if (v > p) p = v;
      }
    }
    return p;
  }

  /** True sample peak in dBFS (-Infinity for silence). */
  peakDb(start = 0, end = this.length) {
    const p = this.peak(start, end);
    return p > 0 ? 20 * Math.log10(p) : -Infinity;
  }

  /** RMS across all channels. */
  rms(start = 0, end = this.length) {
    const n = Math.max(1, (end - start) * this.numberOfChannels);
    let sum = 0;
    for (const ch of this.channels) {
      for (let i = start; i < end; i++) sum += ch[i] * ch[i];
    }
    return Math.sqrt(sum / n);
  }

  rmsDb(start = 0, end = this.length) {
    const r = this.rms(start, end);
    return r > 0 ? 20 * Math.log10(r) : -Infinity;
  }

  /** Scalar multiply in place. */
  scale(gain, start = 0, end = this.length) {
    if (gain === 1) return this;
    for (const ch of this.channels) {
      for (let i = start; i < end; i++) ch[i] *= gain;
    }
    return this;
  }

  /** Add another buffer into this one at an offset, with gain. */
  add(other, offsetFrames = 0, gain = 1) {
    const off = Math.round(offsetFrames);
    const n = Math.min(other.length, this.length - off);
    if (n <= 0) return this;
    const srcCh = other.numberOfChannels;
    const dstCh = this.numberOfChannels;
    for (let c = 0; c < dstCh; c++) {
      const src = other.channels[Math.min(c, srcCh - 1)];
      const dst = this.channels[c];
      for (let i = 0; i < n; i++) dst[i + off] += src[i] * gain;
    }
    return this;
  }

  /** Copy a channel into the start of a new buffer region. */
  write(channelIndex, source, offsetFrames = 0) {
    const dst = this.channels[channelIndex];
    const off = Math.round(offsetFrames);
    const n = Math.min(source.length, dst.length - off);
    if (n > 0) dst.set(source.subarray(0, n), off);
    return this;
  }

  /** Slice preserving all channels. */
  slice(startFrames, endFrames = this.length) {
    const s = Math.max(0, Math.floor(startFrames));
    const e = Math.min(this.length, Math.floor(endFrames));
    const n = Math.max(0, e - s);
    const out = new AudioBuffer(this.numberOfChannels, n, this.sampleRate);
    for (let c = 0; c < this.numberOfChannels; c++) {
      out.channels[c].set(this.channels[c].subarray(s, s + n));
    }
    return out;
  }

  /**
   * Equal-power pan to stereo, in place-ish.
   * pan: -1 (hard left) .. +1 (hard right)
   * Returns a new stereo buffer.
   */
  toStereo(pan = 0) {
    if (this.numberOfChannels === 2 && pan === 0) return this;
    const out = new AudioBuffer(2, this.length, this.sampleRate);
    const angle = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
    const gl = Math.cos(angle);
    const gr = Math.sin(angle);
    if (this.numberOfChannels === 1) {
      const src = this.channels[0];
      const l = out.channels[0];
      const r = out.channels[1];
      for (let i = 0; i < this.length; i++) {
        l[i] = src[i] * gl * Math.SQRT2;
        r[i] = src[i] * gr * Math.SQRT2;
      }
    } else {
      // Mid/side pan of an existing stereo pair.
      const L = this.channels[0];
      const R = this.channels[1];
      const ol = out.channels[0];
      const or = out.channels[1];
      const wl = Math.min(1, 2 * (1 - Math.max(0, pan)));
      const wr = Math.min(1, 2 * (1 + Math.min(0, pan)));
      for (let i = 0; i < this.length; i++) {
        ol[i] = L[i] * wl;
        or[i] = R[i] * wr;
      }
    }
    return out;
  }
}

/** Linear-interpolated sample read with bounds safety. */
export function sampleAt(data, pos) {
  if (pos <= 0) return data[0];
  const i = pos | 0;
  if (i >= data.length - 1) return data[data.length - 1];
  const f = pos - i;
  return data[i] * (1 - f) + data[i + 1] * f;
}

/** Linear resample of a mono/stereo buffer between sample rates. */
export function resampleLinear(buf, targetRate) {
  if (buf.sampleRate === targetRate) return buf;
  const ratio = targetRate / buf.sampleRate;
  const newLen = Math.max(1, Math.round(buf.length * ratio));
  const out = new AudioBuffer(buf.numberOfChannels, newLen, targetRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.channels[c];
    const dst = out.channels[c];
    for (let i = 0; i < newLen; i++) {
      const pos = i / ratio;
      const j = Math.floor(pos);
      const f = pos - j;
      const a = src[Math.min(j, src.length - 1)];
      const b = src[Math.min(j + 1, src.length - 1)];
      dst[i] = a + (b - a) * f;
    }
  }
  return out;
}

/** Sum a list of buffers into a fresh buffer of the max length. */
export function sumBuffers(buffers, channels = 2, sampleRate = 44100) {
  const len = buffers.reduce((m, b) => Math.max(m, b.length), 0);
  const out = new AudioBuffer(channels, len, sampleRate);
  for (const b of buffers) out.add(b, 0, 1);
  return out;
}

/** Convert dBFS to linear gain. */
export function dbToGain(db) {
  return db === -Infinity ? 0 : Math.pow(10, db / 20);
}

/** Convert linear gain to dBFS. */
export function gainToDb(gain) {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smoothstep easing. */
export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}
