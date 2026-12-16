/**
 * Living Sound — persistent sound-source ecosystem.
 *
 * The 0.1.1 model placed individual clips on a timeline. That is why it read as
 * "a collection of effects": each event existed once, started and stopped, and
 * nothing was continuously responsible for the space.
 *
 * This model inverts it. An environment is a set of *persistent sources*, each
 * with a position, a behaviour, an internal state, and relations to other
 * sources. Time is sampled in behavioural steps and each source decides for
 * itself whether to act. Consequences that follow from that:
 *
 *   - continuity is structural: the bed sources are always running, so there is
 *     no seam to loop;
 *   - variation is emergent: a source's next action depends on its own history;
 *   - silence is a state, not an absence: a source can be quiet for a while
 *     without the rest of the scene stopping;
 *   - causality is expressible: source A can be gated by source B, so thunder
 *     only follows rain, and a door only opens if someone is home.
 *
 * Determinism is preserved because every random decision draws from a seeded
 * generator derived per source, and time is advanced in fixed steps rather than
 * event-driven jumps.
 */

import { Rng, deriveSeed } from "../dsp/rng.js";
import { clamp } from "../dsp/buffer.js";

const TAU = Math.PI * 2;

/**
 * Slow, non-periodic modulation.
 *
 * The reason 0.1.1 textures sounded frozen is that a filtered noise bed with
 * constant gain is statistically identical at every instant. Real wind, rain and
 * rooms are never stationary: they swell and settle on scales of seconds. This
 * generator produces smooth motion at several incommensurate rates so the result
 * does not repeat on an audible cycle.
 */
export class Drift {
  /**
   * @param {Rng} rng
   * @param {object} opts
   * @param {number} opts.rate   approximate cycles per second (0.02 = very slow)
   * @param {number} opts.depth  0..1 modulation depth
   * @param {number} opts.layers number of incommensurate partial layers
   */
  constructor(rng, { rate = 0.05, depth = 0.3, layers = 3 } = {}) {
    this.rng = rng;
    this.depth = depth;
    this.layers = [];
    for (let i = 0; i < layers; i++) {
      // Irrational-ish ratios keep the combined motion from repeating.
      const ratio = [1, 1.618, 2.414, 3.732][i % 4];
      this.layers.push({
        phase: rng.float(0, TAU),
        freq: TAU * rate * ratio * rng.float(0.8, 1.25),
        amp: 1 / (i + 1),
      });
    }
    this.norm = this.layers.reduce((a, l) => a + l.amp, 0);
    this.t = 0;
  }

  /** Advance by dt seconds; returns a value in [-depth, +depth]. */
  step(dt) {
    this.t += dt;
    let v = 0;
    for (const l of this.layers) v += Math.sin(l.phase + this.t * l.freq) * l.amp;
    return (v / this.norm) * this.depth;
  }

  /** Value in [0,1] instead of signed. */
  unit(dt) {
    return clamp(0.5 + this.step(dt) * 0.5, 0, 1);
  }
}

/**
 * A persistent source of sound within an environment.
 *
 * Kinds:
 *   bed      continuous, always present (rain, wind, room tone)
 *   interval sparse punctual events (drips, birds, creaks, distant traffic)
 *   burst    rare, loud, with a long decay (thunder, a door slam)
 *
 * The kind is not a preset — it describes *how* the source distributes energy
 * over time, and the parameters are what make it a specific sound.
 */
export class Source {
  /**
   * @param {object} spec
   * @param {string} spec.id
   * @param {"bed"|"interval"|"burst"} spec.kind
   * @param {object} spec.position  { x, y } normalized -1..1, x = left/right
   * @param {object} spec.behaviour
   * @param {object} [spec.relation]
   */
  constructor(spec, rng, { sceneDuration = null } = {}) {
    this.id = spec.id;
    this.kind = spec.kind;
    this.spec = spec;
    this.rng = rng;
    // Must be set BEFORE _scheduleFirst(), which reads it to scale the first
    // opportunity to the scene. Assigning it afterwards left rare sources
    // scheduled past the end of the render.
    this.sceneDuration = sceneDuration;

    // Audio binding is part of the source's identity, not an afterthought:
    // the renderer reads these to resolve what this source sounds like. omitting
    // them made every event resolve to nothing while the simulation looked fine.
    this.sound = spec.sound ?? null;
    this.procedural = spec.procedural ?? null;
    this.synthetic = spec.synthetic ?? false;
    this.unbound = spec.unbound ?? false;
    this.unboundReason = spec.reason ?? null;

    // 0.2.1: a bed may be backed by real field recordings instead of synthesis.
    // `field` is the preference list of recording ids and `mixTarget` is the dBFS
    // RMS this layer should reach in the mix. They are copied here for the same
    // reason `sound` is: this constructor is a whitelist, so an unlisted binding
    // silently resolves to nothing and the source renders silent while the
    // simulation still looks healthy. Named `mixTarget` rather than `level`
    // because `level()` is an existing method on this class.
    this.field = spec.field ?? null;
    this.mixTarget = spec.target ?? null;
    this.note = spec.note ?? null;

    // 0.2.1-A: a bed can be deliberately silent because the recording it would play
    // is already present elsewhere in the scene. Kept separate from `unbound` so a
    // duplicated bed does not read as a missing one.
    this.suppressed = spec.suppressed ?? false;

    // 0.2.1: where this event's transient should land in dBFS. Copied for the same
    // whitelist reason as `sound`; without it every event falls back to the 0.2
    // placement gain and lands under its bed.
    this.attackTarget = spec.attackDb ?? null;

    this.position = {
      x: clamp(spec.position?.x ?? 0, -1, 1),
      y: clamp(spec.position?.y ?? 0, -1, 1),   // 0 = close, 1 = far
    };
    if (spec.position?.z !== undefined) this.position.z = clamp(spec.position.z, -1, 1);

    this.behaviour = {
      gainDb: spec.behaviour?.gainDb ?? -12,
      // Interval sources: mean time between events.
      meanInterval: spec.behaviour?.meanInterval ?? 4,
      // How much the interval varies (0 = metronomic, 1 = highly irregular).
      intervalJitter: clamp(spec.behaviour?.intervalJitter ?? 0.7, 0, 1),
      // Probability of acting on any given opportunity window.
      probability: clamp(spec.behaviour?.probability ?? 0.55, 0, 1),
      // Slow-level drift.
      driftDepth: clamp(spec.behaviour?.driftDepth ?? 0.25, 0, 1),
      driftRate: spec.behaviour?.driftRate ?? 0.04,
      // Optional grouping: events arrive in clusters rather than alone.
      clusterSize: spec.behaviour?.clusterSize ?? 1,
      // How long a burst rings for (seconds), used for occlusion ducking.
      tailSec: spec.behaviour?.tailSec ?? 0,
      // Movement of the source itself within the scene.
      wander: clamp(spec.behaviour?.wander ?? 0.05, 0, 1),
      // Filter character, expressed as a centre and bandwidth for colouring.
      colour: spec.behaviour?.colour ?? null,
    };

    this.relation = {
      // Only act while the referenced source is currently active/audible.
      requiresSource: spec.relation?.requiresSource ?? null,
      // Suppress while the referenced source is loud (ducking by cause).
      suppressedBy: spec.relation?.suppressedBy ?? null,
      // Probability multiplier while the referenced source is active.
      boostWith: spec.relation?.boostWith ?? null,
      boostFactor: spec.relation?.boostFactor ?? 2.0,
    };

    this.drift = new Drift(rng.fork(`drift:${this.id}`), {
      rate: this.behaviour.driftRate,
      depth: this.behaviour.driftDepth,
    });

    this.wanderDrift = new Drift(rng.fork(`wander:${this.id}`), {
      rate: 0.03,
      depth: 1,
      layers: 2,
    });

    // Internal state
    this.time = 0;
    this.nextAction = this._scheduleFirst();
    this.clusterRemaining = 0;
    this.clusterIntervals = 0;
    this.tailUntil = 0;
    this.lastActionAt = -Infinity;
    this.currentLevel = 0;      // 0..1, for relation queries
    this.actionCount = 0;
    this.quietSince = 0;
  }

  _scheduleFirst() {
    // Stagger the first action so sources do not all fire at t=0. The stagger is
    // proportional to the scene, not to the (possibly very long) interval: a
    // 34 s-interval whistle in a 24 s scene still gets an early opportunity.
    const scale = Math.min(this.behaviour.meanInterval, this.sceneDuration ?? this.behaviour.meanInterval);
    return this.rng.float(0.08, 0.75) * Math.max(0.4, scale);
  }

  /**
   * Draw the next interval with the configured jitter.
   *
   * Jitter is applied multiplicatively with a log-normal-ish spread, which keeps
   * the interval positive and produces the long-tail irregularity of natural
   * events. A uniform jitter would still betray a minimum spacing.
   *
   * The interval is also bounded by the scene length. A source whose natural
   * period exceeds the scene would otherwise be silent for the entire render —
   * which is not "sparse", it is absent, and it reads as a missing element
   * rather than as restraint.
   */
  _nextInterval() {
    const mean = Math.max(0.05, this.behaviour.meanInterval);
    const j = this.behaviour.intervalJitter;
    const spread = Math.log(1 + j * 3);
    const factor = Math.exp(this.rng.gaussian() * spread * 0.5);
    let interval = clamp(mean * factor, mean * 0.12, mean * 5);

    if (this.sceneDuration && this.sceneDuration > 0) {
      // Keep at least a few opportunities per scene, even for rare sources.
      const cap = this.sceneDuration * 0.55;
      if (interval > cap) interval = cap;
    }
    return interval;
  }

  /** Whether this source is audible right now, used by dependent sources. */
  get active() {
    if (this.kind === "bed") return this.currentLevel > 0.15;
    return this.time < this.tailUntil || (this.time - this.lastActionAt) < 0.6;
  }

  /** Current modal level including drift and any ducking. */
  level(ctx) {
    if (this.kind === "bed") {
      let l = 1 + this.drift.step(ctx.dt);
      // Occlusion: a dominant closer source reduces this one.
      l *= ctx.occlusionFor ? ctx.occlusionFor(this) : 1;
      return clamp(l, 0.05, 2.5);
    }
    // Punctual sources have no continuous level; they report their last action.
    return this.time < this.tailUntil ? 1 : 0;
  }

  /**
   * Advance the source by dt and return the actions it emits this step.
   * @returns {{at:number, kind:string, velocity:number, pan:number, distance:number, variant:number}[]}
   */
  step(ctx) {
    this.time += ctx.dt;
    this.currentLevel = this.level(ctx);

    const actions = [];

    if (this.kind === "bed") {
      // Beds never "act"; they are rendered as continuous layers elsewhere.
      this._updateWander(ctx.dt);
      return actions;
    }

    // A source whose precondition is unmet stays silent. This is the mechanism
    // that turns independent effects into a coherent scene.
    const gate = this._gateOpen(ctx);
    if (!gate) {
      this.quietSince += ctx.dt;
      // Keep the schedule moving so the source does not fire immediately when
      // the gate reopens — that would sound mechanical.
      if (this.time >= this.nextAction) this.nextAction = this.time + this._nextInterval() * 0.5;
      return actions;
    }
    this.quietSince = 0;

    if (this.kind === "interval" || this.kind === "burst") {
      while (this.time >= this.nextAction) {
        const p = this._effectiveProbability(ctx);
        if (this.rng.chance(p)) {
          // _emit returns a LIST (a cluster is several sounds from one trigger),
          // so it must be spread. Pushing it as one item produced nested arrays,
          // which made every downstream consumer see `at` as an array and
          // silently discard the event.
          const cluster = this._emit(ctx);
          for (const a of cluster) actions.push(a);
          this.nextAction = this.time + this._nextInterval();
        } else {
          // A failed roll must not consume a whole period. With a 17 s interval
          // and probability 0.3, skipping a full period pushed the next attempt
          // past the end of a 24 s scene, so the source never fired at all.
          // Instead, retry after a short fraction of the period, which preserves
          // the intended average rate without starving short scenes.
          this.nextAction = this.time + Math.max(0.25, this._nextInterval() * 0.18);
        }
        if (actions.length > 40) break; // hard guard
      }
    }

    this._updateWander(ctx.dt);
    return actions;
  }

  _effectiveProbability(ctx) {
    let p = this.behaviour.probability;
    const r = this.relation;
    if (r.boostWith && ctx.isActive(r.boostWith)) p *= r.boostFactor;
    if (r.suppressedBy && ctx.isLoud(r.suppressedBy)) p *= 0.15;
    return clamp(p, 0, 1);
  }

  _gateOpen(ctx) {
    const r = this.relation;
    if (r.requiresSource && !ctx.isActive(r.requiresSource)) return false;
    if (r.suppressedBy && ctx.isLoud(r.suppressedBy, 0.7)) return false;
    return true;
  }

  _updateWander(dt) {
    const w = this.behaviour.wander;
    if (w <= 0) return;
    const d = this.wanderDrift.step(dt);
    this.position.x = clamp(this.position.x + d * w * dt * 0.35, -1, 1);
  }

  _emit(ctx) {
    this.actionCount++;
    this.lastActionAt = this.time;
    if (this.behaviour.tailSec > 0) this.tailUntil = this.time + this.behaviour.tailSec * this.rng.float(0.7, 1.4);

    // Cluster: a single trigger may produce a short group of closely spaced
    // sounds (a step scuffing, a bird trill, a sequence of drips).
    const n = this.behaviour.clusterSize > 1
      ? this.rng.int(1, Math.round(this.behaviour.clusterSize))
      : 1;

    const spread = 0.12 + this.rng.float(0, 0.35);
    const out = [];
    for (let i = 0; i < n; i++) {
      const dt = i === 0 ? 0 : spread * i * this.rng.float(0.7, 1.3);
      // Pan follows position, with a small independent jitter so repeated
      // events from one source are not perfectly co-located.
      const pan = clamp(
        this.position.x * (0.35 + 0.65 * (1 - this.position.y)) + this.rng.float(-0.06, 0.06),
        -1, 1,
      );
      out.push({
        at: this.time + dt,
        kind: this.kind,
        sourceId: this.id,
        velocity: this.rng.float(0.45, 1.0),
        pan,
        distance: clamp(this.position.y + this.rng.float(-0.05, 0.08), 0, 1),
        variant: this.rng.int(0, 999),
      });
    }
    return out;
  }
}

/**
 * An environment: a set of sources plus a room.
 *
 * The room is not decoration. It carries the acoustic consequences that make a
 * place feel inhabited: how much sound comes back, how long it takes, how far
 * sources can be heard before they vanish.
 */
export class Environment {
  constructor(spec, { seed = 0, duration = null } = {}) {
    this.spec = spec;
    this.seed = seed;
    this.id = spec.id;
    this.duration = duration;
    this.room = {
      size: clamp(spec.room?.size ?? 0.5, 0, 1),
      brightness: clamp(spec.room?.brightness ?? 0.5, 0, 1),
      // How much of the direct sound returns as reflection.
      reflectivity: clamp(spec.room?.reflectivity ?? 0.4, 0, 1),
      // Reverberation time in seconds.
      decaySec: spec.room?.decaySec ?? 1.2,
      // Perspective: how enclosed the listener is.
      enclosure: clamp(spec.room?.enclosure ?? 0.4, 0, 1),
    };

    this.sources = spec.sources
      // An unbound source is a declared absence, not an active one. Keeping it in
      // the simulation would consume scheduling slots and report phantom gaps for
      // a sound the scene was deliberately designed without.
      .filter((s) => !s.unbound)
      .map((s, i) => {
        const rng = new Rng(deriveSeed(seed, `source:${this.id}:${s.id ?? i}`));
        return new Source({ ...s, id: s.id ?? `src${i}` }, rng, { sceneDuration: duration });
      });
    this._index = new Map(this.sources.map((s) => [s.id, s]));
    this.time = 0;
  }

  source(id) {
    return this._index.get(id);
  }

  /**
   * Advance the whole environment by dt and collect punctuation events.
   *
   * Beds are not "events": they run continuously and are rendered as layers, so
   * they contribute no actions. Only punctual and burst sources emit.
   */
  step(dt) {
    const ctx = {
      dt,
      time: this.time,
      isActive: (id) => {
        const s = this._index.get(id);
        return s ? s.active : false;
      },
      isLoud: (id, threshold = 0.5) => {
        const s = this._index.get(id);
        return s ? s.currentLevel > threshold : false;
      },
      occlusionFor: (s) => this._occlusionFor(s),
    };

    const events = [];
    for (const s of this.sources) {
      const acts = s.step(ctx);
      for (const a of acts) events.push(a);
    }
    this.time += dt;
    events.sort((a, b) => a.at - b.at);
    return events;
  }

  /**
   * Occlusion / masking: a loud close source hides quieter distant ones.
   *
   * This is what prevents the "everything at once" flatness: when the rain is
   * heavy, the distant birds genuinely recede rather than merely being turned
   * down by a mixer.
   */
  _occlusionFor(target) {
    let mask = 1;
    for (const s of this.sources) {
      if (s === target) continue;
      if (s.currentLevel < 0.5) continue;
      if (s.position.y >= target.position.y) continue;   // no masking from equal-or-farther
      const proximity = 1 - clamp(target.position.y - s.position.y, 0, 1);
      mask *= 1 - 0.35 * proximity * s.currentLevel;
    }
    return clamp(mask, 0.15, 1);
  }

  /** Beds, for the renderer to build continuous layers. */
  beds() {
    return this.sources.filter((s) => s.kind === "bed");
  }
}
