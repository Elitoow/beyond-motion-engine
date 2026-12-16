/**
 * Humanisation — deterministic.
 *
 * Two rules keep this musical rather than random:
 *  1. Timing deviation follows voice role: melody leads slightly, bass sits
 *     behind the beat, inner voices stay locked.
 *  2. Deviation is correlated between consecutive notes, so a phrase breathes
 *     together instead of every note drifting independently.
 *
 * All randomness comes from the seeded Rng, so a project renders identically.
 */

/** One-pole smoothed noise generator for correlated deviation. */
class Drift {
  constructor(rng, amount, smoothing = 0.35) {
    this.rng = rng;
    this.amount = amount;
    this.smoothing = smoothing;
    this.value = 0;
  }
  next() {
    const target = this.rng.float(-1, 1) * this.amount;
    this.value += (target - this.value) * this.smoothing;
    return this.value;
  }
}

export class Humanizer {
  /**
   * @param {import("../dsp/rng.js").Rng} rng
   * @param {object} opts
   * @param {number} opts.timingMs   max timing deviation in ms
   * @param {number} opts.velocity   max velocity deviation (0..1)
   * @param {number} opts.articulation max note length scaling deviation
   */
  constructor(rng, { timingMs = 7, velocity = 0.08, articulation = 0.06 } = {}) {
    this.rng = rng;
    this.timingMs = timingMs;
    this.velocityAmount = velocity;
    this.articulationAmount = articulation;
    this.timingDrift = {
      melody: new Drift(rng, timingMs),
      bass: new Drift(rng, timingMs),
      inner: new Drift(rng, timingMs * 0.4),
    };
    this.velocityDrift = new Drift(rng, velocity);
  }

  /** Role bias: melody slightly ahead, bass slightly behind, inner locked. */
  static roleBias(role) {
    switch (role) {
      case "melody": return -0.12;
      case "bass": return +0.10;
      case "pad": return 0.0;
      default: return 0.0;
    }
  }

  apply(note, role = "inner") {
    const drift = this.timingDrift[role] || this.timingDrift.inner;
    const bias = Humanizer.roleBias(role);
    const timingSec = (drift.next() + bias * this.timingMs) / 1000;
    const vel = Math.max(0.02, Math.min(1,
      (note.vel ?? 0.7) + this.velocityDrift.next()));
    const artic = 1 + this.rng.float(-1, 1) * this.articulationAmount;
    return {
      ...note,
      time: Math.max(0, note.time + timingSec),
      dur: Math.max(0.03, (note.dur ?? 0.5) * artic),
      vel,
    };
  }

  /** Apply to a whole note list with per-role generators. */
  applyAll(notes, roleOf = () => "inner") {
    return notes.map((n) => this.apply(n, roleOf(n)));
  }
}
