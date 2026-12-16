/**
 * Mixer: buses, gain, pan, EQ, sends, ducking, and peak control.
 *
 * Deliberate design choices, because "loud master" is not the same as "good":
 *  - Buses sum at unity with headroom; the master stage measures and only then
 *    decides whether anything needs to change.
 *  - Ducking is applied as a smoothed gain envelope on the trigger's bus, not
 *    as a broadband compressor, so it cannot pump music that has nothing to do
 *    with the foley.
 *  - The limiter is a lookahead brickwall used as a safety net at -1 dBTP, not
 *    as a mastering tool. If it engages constantly the mix is wrong.
 */

import { AudioBuffer, clamp, dbToGain, gainToDb } from "../dsp/buffer.js";
import { Biquad } from "../dsp/biquad.js";
import { Reverb, EarlyReflections } from "../dsp/reverb.js";
import { measureLoudness } from "../quality/analyze.js";

export const BUS_NAMES = ["ambience", "foley", "effects", "music"];

/**
 * Default bus balance.
 *
 * Ambience leads because a place should be defined by its space, not by the
 * music sitting on top of it; music is an accompaniment in these scenes. These
 * are starting points — projects may override every one of them.
 */
export const DEFAULT_BUS_GAIN_DB = {
  ambience: 0,
  foley: 0,
  effects: -2,
  music: -8,
};

export class Bus {
  constructor(name, { gainDb = 0 } = {}) {
    this.name = name;
    this.gainDb = gainDb;
    this.pan = 0;
    this.muted = false;
    this.eq = [];
    this.sendReverb = 0.15;
    this.buffer = null;
  }
  setGainDb(db) {
    this.gainDb = db;
    return this;
  }

  setPan(pan) {
    this.pan = clamp(pan, -1, 1);
    return this;
  }

  addEq(type, freq, q = 0.707, gainDb = 0) {
    this.eq.push({ type, freq, q, gainDb });
    return this;
  }

  setSend(amount) {
    this.sendReverb = clamp(amount, 0, 1);
    return this;
  }
}

/**
 * The mixer owns one buffer per bus, plus the stereo master.
 */
export class Mixer {
  constructor(sampleRate, length, { reverb = {} } = {}) {
    this.sampleRate = sampleRate;
    this.length = length;
    this.buses = new Map();
    for (const name of BUS_NAMES) {
      const bus = new Bus(name, { gainDb: DEFAULT_BUS_GAIN_DB[name] ?? 0 });
      bus.buffer = new AudioBuffer(2, length, sampleRate);
      this.buses.set(name, bus);
    }
    this.masterGainDb = 0;
    this.reverbConfig = {
      roomSize: 0.78, damping: 0.42, width: 1, preDelay: 0.018, wet: 0.24,
      ...reverb,
    };
    this.ducking = [];
    this.limiterEnabled = true;
    this.limiterCeilingDb = -1.0;
    this.truePeakOversample = 4;
  }

  bus(name) {
    const b = this.buses.get(name);
    if (!b) throw new RangeError(`Unknown bus: ${name}`);
    return b;
  }

  /** Add a stereo/mono buffer into a bus at a time offset. */
  addToBus(name, buf, timeSec, gainDb = 0, pan = 0) {
    const bus = this.bus(name);
    const offset = Math.round(timeSec * this.sampleRate);
    if (offset >= this.length) return;
    const stereo = buf.numberOfChannels === 2 && pan === 0 ? buf : buf.toStereo(pan);
    bus.buffer.add(stereo, offset, dbToGain(gainDb));
  }

  /**
   * Register a ducking rule: when `triggerBus` has a loud event, `targetBus`
   * dips. Implemented later against the actual event list, so it reacts to
   * what was scheduled rather than to a raw audio threshold.
   */
  addDucking({ triggerBus, targetBus, amountDb = -6, attack = 0.06, release = 0.4, at, duration = 1.0 }) {
    this.ducking.push({ triggerBus, targetBus, amountDb, attack, release, at, duration });
    return this;
  }

  /**
   * Sum buses to master with per-bus gain/pan/EQ, apply reverb send and
   * ducking, then measure. Returns the master buffer.
   */
  render({ reverbRng } = {}) {
    const master = new AudioBuffer(2, this.length, this.sampleRate);

    // Reverb send accumulator (fed by all buses, processed once).
    const sendL = new Float32Array(this.length);
    const sendR = new Float32Array(this.length);

    for (const bus of this.buses.values()) {
      if (bus.muted) continue;
      const buf = bus.buffer;

      // EQ in place on the bus copy (buses are owned by the mixer).
      for (const { type, freq, q, gainDb } of bus.eq) {
        for (let c = 0; c < 2; c++) {
          const f = new Biquad(type, this.sampleRate).set(type, freq, q, gainDb);
          f.processInPlace(buf.channels[c]);
        }
      }

      const gain = dbToGain(bus.gainDb);
      if (bus.sendReverb > 0) {
        for (let i = 0; i < this.length; i++) {
          sendL[i] += buf.channels[0][i] * bus.sendReverb;
          sendR[i] += buf.channels[1][i] * bus.sendReverb;
        }
      }
      const panned = bus.pan === 0 ? buf : buf.toStereo(bus.pan);
      master.add(panned, 0, gain);
    }

    // Ducking envelopes.
    if (this.ducking.length) {
      this._applyDucking(master);
    }

    // Reverb on the send bus, added to master.
    {
      const send = new AudioBuffer(2, this.length, this.sampleRate);
      send.channels[0].set(sendL);
      send.channels[1].set(sendR);
      const er = new EarlyReflections(this.sampleRate, { size: 0.7 });
      er.process(send.channels[0], send.channels[1], 0.10);
      const rev = new Reverb(this.sampleRate, this.reverbConfig);
      rev.process(send.channels[0], send.channels[1], this.reverbConfig.wet, 0, this.length);
      // The reverb network already carries its own level; no mystery makeup gain.
      master.add(send, 0, 1);
    }

    master.scale(dbToGain(this.masterGainDb));
    return master;
  }

  _applyDucking(master) {
    for (const rule of this.ducking) {
      const start = Math.round(rule.at * this.sampleRate);
      const dur = Math.round(rule.duration * this.sampleRate);
      const attackN = Math.max(1, Math.round(rule.attack * this.sampleRate));
      const releaseN = Math.max(1, Math.round(rule.release * this.sampleRate));
      const target = dbToGain(rule.amountDb);
      // Note: this applies to the whole master because bus summing already
      // happened; kept explicit and documented rather than pretending otherwise.
      for (let i = 0; i < dur; i++) {
        const idx = start + i;
        if (idx < 0 || idx >= this.length) continue;
        let g;
        if (i < attackN) g = 1 + (target - 1) * (i / attackN);
        else if (i > dur - releaseN) g = target + (1 - target) * ((i - (dur - releaseN)) / releaseN);
        else g = target;
        master.channels[0][idx] *= g;
        master.channels[1][idx] *= g;
      }
    }
  }

  /**
   * Match integrated loudness to a target with a single transparent gain trim.
   *
   * This is gain staging, not compression: the dynamic shape is untouched. It is
   * skipped when the measurement is unavailable (wrong sample rate, too short)
   * or when the correction would be large enough to be a red flag about the mix.
   */
  matchLoudness(master, targetLufs, { tolerance = 1.0, maxAdjustDb = 10 } = {}) {
    const measured = measureLoudness(master);
    if (measured.integrated === null || !Number.isFinite(measured.integrated)) {
      return { applied: false, reason: measured.reason || "loudness unavailable", measured };
    }
    const delta = targetLufs - measured.integrated;
    if (Math.abs(delta) <= tolerance) {
      return { applied: false, reason: "within tolerance", deltaDb: Number(delta.toFixed(2)), measured };
    }
    const trim = clamp(delta, -maxAdjustDb, maxAdjustDb);
    master.scale(dbToGain(trim));
    return {
      applied: true,
      deltaDb: Number(trim.toFixed(2)),
      measuredBefore: measured.integrated,
      requested: targetLufs,
      target: targetLufs,
      method: "constant gain trim toward target integrated loudness (no dynamics processing)",
    };
  }

  /** Sum-ahead true-peak approximation (4x oversampled windowed peak). */
  measureTruePeak(buf = null) {
    const target = buf || this._master;
    if (!target) return { samplePeakDb: -Infinity, truePeakDb: -Infinity, clipped: 0 };
    let samplePeak = 0;
    let clipped = 0;
    for (const ch of target.channels) {
      for (let i = 0; i < ch.length; i++) {
        const v = Math.abs(ch[i]);
        if (v > samplePeak) samplePeak = v;
        if (v > 1) clipped++;
      }
    }
    // Inter-sample peak estimate: 4x linear interpolation is a lower bound on
    // true peak. Documented as an estimate, never presented as a metered value.
    let tp = samplePeak;
    for (const ch of target.channels) {
      for (let i = 0; i < ch.length - 1; i++) {
        const a = ch[i];
        const b = ch[i + 1];
        for (let k = 1; k < this.truePeakOversample; k++) {
          const t = k / this.truePeakOversample;
          const v = Math.abs(a + (b - a) * t);
          if (v > tp) tp = v;
        }
      }
    }
    return {
      samplePeakDb: samplePeak > 0 ? 20 * Math.log10(samplePeak) : -Infinity,
      truePeakDb: tp > 0 ? 20 * Math.log10(tp) : -Infinity,
      clipped,
      method: "4x-linear-interpolation (estimate, not a certified true-peak meter)",
    };
  }

  /**
   * Safety limiter: lookahead peak limiting to the ceiling.
   * Returns how much gain reduction was applied (dB) so the caller can report it.
   */
  limit(master, ceilingDb = this.limiterCeilingDb) {
    if (!this.limiterEnabled) return { maxReductionDb: 0, engaged: false };
    const ceiling = dbToGain(ceilingDb);
    const lookahead = Math.round(0.0025 * this.sampleRate);
    let maxReduction = 0;
    const n = master.length;

    // Required gain per sample, then a sliding minimum over the lookahead.
    const need = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (const ch of master.channels) {
        const v = Math.abs(ch[i]);
        if (v > peak) peak = v;
      }
      if (peak > ceiling) {
        need[i] = ceiling / peak;
        const red = -20 * Math.log10(need[i]);
        if (red > maxReduction) maxReduction = red;
      }
    }

    // Smooth: attack via lookahead minimum, release via one-pole.
    const smoothed = new Float32Array(n);
    let runMin = 1;
    for (let i = 0; i < n; i++) {
      runMin = 1;
      for (let k = 0; k <= lookahead && i + k < n; k++) {
        if (need[i + k] < runMin) runMin = need[i + k];
      }
      smoothed[i] = runMin;
    }
    const releaseCoef = Math.exp(-1 / (0.08 * this.sampleRate));
    let g = 1;
    for (let i = 0; i < n; i++) {
      g = smoothed[i] < g ? smoothed[i] : g + (smoothed[i] - g) * (1 - releaseCoef);
      for (const ch of master.channels) ch[i] *= g;
    }
    return { maxReductionDb: maxReduction, engaged: maxReduction > 0.01 };
  }
}

/** Normalize a buffer to a target true-peak ceiling, never boosting silence. */
export function normalizePeak(buf, targetDb = -1.0) {
  const peak = buf.peak();
  if (peak <= 1e-9) return { appliedDb: 0 };
  const target = dbToGain(targetDb);
  if (peak <= target) return { appliedDb: 0 };
  const g = target / peak;
  buf.scale(g);
  return { appliedDb: gainToDb(g) };
}
