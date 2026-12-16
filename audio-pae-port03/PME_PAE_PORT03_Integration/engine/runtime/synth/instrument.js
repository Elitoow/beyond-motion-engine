/**
 * Instruments: the layer between an abstract note and audible samples.
 *
 * Two families share one interface:
 *   SampledInstrument — real CC0 recordings, pitch-shifted with linear
 *                       interpolation from the nearest measured root, with
 *                       round-robin variation so repeats are not identical.
 *   SynthInstrument   — procedural fallbacks (pads, bells, noise textures)
 *                       used where a recording does not exist or where the
 *                       sound is stylised on purpose.
 *
 * The composer only ever asks for `instrument.play(note)`, so swapping a
 * sampled piano for a synth pad requires no change to musical logic.
 */

import { AudioBuffer, resampleLinear, clamp, dbToGain } from "../dsp/buffer.js";
import { adsr } from "../dsp/envelope.js";

/** Linear-interpolated pitch shift that changes length. */
export function pitchShift(buf, semitones, targetLength = null) {
  const ratio = Math.pow(2, semitones / 12);
  if (ratio === 1 && targetLength === null) return buf;
  const outLen = targetLength ?? Math.max(1, Math.round(buf.length / ratio));
  const out = new AudioBuffer(buf.numberOfChannels, outLen, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.channels[c];
    const dst = out.channels[c];
    const last = src.length - 1;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const j = pos | 0;
      const f = pos - j;
      // Clamp at the tail instead of writing zero: a zeroed final sample is a
      // click, and a click at the end of every shifted note is audible.
      const a = src[j > last ? last : j];
      const b = src[j + 1 > last ? last : j + 1];
      dst[i] = a + (b - a) * f;
    }
  }
  return out;
}

/**
 * Sampled multisample instrument.
 *
 * `samples` is [{midi, file, audio}] sorted by midi. Playback picks the nearest
 * sample at or below the target, or the closest available, then shifts.
 */
export class SampledInstrument {
  constructor({ id, samples, sampleRate, releaseTime = 0.25, gainDb = 0 }) {
    if (!samples || samples.length === 0) throw new Error(`instrument ${id} has no samples`);
    this.id = id;
    this.sampleRate = sampleRate;
    this.samples = samples.slice().sort((a, b) => a.midi - b.midi);
    this.releaseTime = releaseTime;
    this.gainDb = gainDb;
    this._rr = new Map();
    this.minMidi = this.samples[0].midi;
    this.maxMidi = this.samples[this.samples.length - 1].midi;
  }

  /** Nearest sample for a MIDI note; prefers the one below to avoid chipmunking. */
  _nearest(midi) {
    let best = this.samples[0];
    let bestDist = Infinity;
    for (const s of this.samples) {
      const d = Math.abs(s.midi - midi);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    // If both a below and an above sample are equally close, prefer below.
    if (best.midi > midi) {
      const below = this.samples.filter((s) => s.midi <= midi).pop();
      if (below && midi - below.midi <= best.midi - midi) return below;
    }
    return best;
  }

  /** Round-robin among equally-rooted samples so repeats vary. */
  _pickVariant(rootMidi, rng) {
    const same = this.samples.filter((s) => s.midi === rootMidi);
    if (same.length === 1) return same[0];
    return same[rng.int(0, same.length - 1)];
  }

  /**
   * Fold a requested note by octaves until it sits near the recorded range.
   *
   * Shifting a cello sample up 27 semitones destroys its formants; transposing
   * by octaves keeps the instrument recognisable and is what a player would do.
   */
  _foldIntoRange(midi) {
    let m = midi;
    let guard = 0;
    // Allow up to a major third outside the recorded range before folding:
    // a 4-semitone shift is musically transparent, an octave-less 15 is not.
    const margin = 4;
    while (m < this.minMidi - margin && guard++ < 12) m += 12;
    while (m > this.maxMidi + margin && guard++ < 12) m -= 12;
    return m;
  }

  /**
   * Render a note into a stereo buffer region.
   * @param {object} note {midi, startSec, durationSec|dur, velocity, pan, detuneCents}
   * @param {object} ctx {length, sampleRate, rng}
   */
  play(note, ctx) {
    const { length, rng } = ctx;
    const sr = this.sampleRate;
    const startSample = Math.round(note.startSec * sr);
    const noteDur = Math.max(0.02, note.durationSec ?? note.dur ?? 1);
    const targetMidi = this._foldIntoRange(note.midi);
    const sample = this._pickVariant(this._nearest(targetMidi).midi, rng);
    const detune = (note.detuneCents || 0) / 100;
    const semis = targetMidi - sample.midi + detune;

    // Upper notes ring shorter — a real piano's top octave dies fast.
    const keyScale = clamp(1.1 - (targetMidi - 60) / 90, 0.35, 1.4);
    const maxLen = Math.round(noteDur * sr * 1.6);
    let src = sample.audio;
    if (semis !== 0) src = pitchShift(src, semis);

    const n = Math.min(src.length, Math.max(1, maxLen), Math.max(0, length - startSample));
    if (n <= 0) return null;

    const out = new AudioBuffer(2, Math.max(n, Math.round(noteDur * sr)), sr);
    const releaseN = Math.min(n, Math.round(this.releaseTime * sr));
    const sustainEnd = Math.max(0, n - releaseN);
    const vel = Math.pow(clamp(note.velocity ?? 0.8, 0, 1), 1.4);
    const gain = dbToGain(this.gainDb) * vel * keyScale;

    for (let i = 0; i < n; i++) {
      let g = 1;
      if (i > sustainEnd) g = (n - i) / Math.max(1, releaseN);
      // attack shaping so a hard cut cannot click
      if (i < 64) g *= i / 64;
      const l = src.channels[0][i] * g * gain;
      const r = (src.channels[1] || src.channels[0])[i] * g * gain;
      out.channels[0][i] = l;
      out.channels[1][i] = r;
    }
    return { audio: out, offset: startSample, pan: note.pan ?? 0 };
  }
}

/**
 * Procedural instrument built from a render function.
 * spec.render(out, start, end, note, ctx) writes into a stereo AudioBuffer.
 */
export class SynthInstrument {
  constructor({ id, spec, sampleRate, gainDb = 0 }) {
    this.id = id;
    this.spec = spec;
    this.sampleRate = sampleRate;
    this.gainDb = gainDb;
  }

  play(note, ctx) {
    const sr = this.sampleRate;
    const startSample = Math.round(note.startSec * sr);
    const noteDur = Math.max(0.02, note.durationSec ?? note.dur ?? 1);
    const totalLen = Math.round(Math.min(noteDur * 1.5, ctx.length / sr) * sr);
    const n = Math.min(totalLen, Math.max(1, ctx.length - startSample));
    if (n <= 0) return null;
    const out = new AudioBuffer(2, Math.max(1, Math.round(noteDur * sr)), sr);
    this.spec.render(out, 0, n, note, ctx, dbToGain(this.gainDb));
    return { audio: out, offset: startSample, pan: note.pan ?? 0 };
  }
}
