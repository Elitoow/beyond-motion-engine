/**
 * Living Sound — environment simulation to audio.
 *
 * Pipeline:
 *   1. build the Environment (sources + room)
 *   2. run the behavioural simulation at a fine step, collecting events and
 *      recording each source's level over time
 *   3. render beds as continuous layers whose gain follows the simulated level
 *   4. render events with distance, occlusion and room reflections
 *   5. apply the room once, to the whole bus, so tails overlap naturally
 *
 * The simulation runs before any audio is made, which is what allows a source's
 * behaviour to depend on another source's state without creating ordering
 * problems in the render.
 */

import { AudioBuffer, clamp, dbToGain } from "../dsp/buffer.js";
import { Rng, deriveSeed } from "../dsp/rng.js";
import { Biquad } from "../dsp/biquad.js";
import { Environment } from "./living.js";
import { getLivingEnvironment } from "./living-environments.js";
import { renderBedLayer, placeEvent, applyRoom } from "./living-render.js";
import { BED_MATERIALS } from "../synth/bed-materials.js";
import { PROCEDURAL_SOURCES } from "../synth/procedural-sources.js";

const SIM_STEP = 0.005; // 5 ms behavioural resolution

/**
 * Run the ecosystem forward, returning events and per-source level curves.
 *
 * @returns {{
 *   events: object[],
 *   levelCurves: Map<string, Float32Array>,
 *   eventCounts: Map<string, number>,
 *   stats: object,
 * }}
 */
export function simulate(envSpec, { duration, seed = 0, sampleRate = 48000 }) {
  const env = new Environment(envSpec, { seed, duration });
  const steps = Math.ceil(duration / SIM_STEP);
  const events = [];
  const counts = new Map();

  // Record each bed's level at every step so the rendered audio can follow the
  // simulation rather than inventing its own independent drift.
  const curves = new Map();
  for (const s of env.sources) {
    if (s.kind === "bed") curves.set(s.id, new Float32Array(steps));
  }

  for (let i = 0; i < steps; i++) {
    const t = i * SIM_STEP;
    const evs = env.step(SIM_STEP);
    for (const e of evs) {
      if (e.at <= duration) {
        events.push(e);
        counts.set(e.sourceId, (counts.get(e.sourceId) ?? 0) + 1);
      }
    }
    for (const s of env.beds()) {
      curves.get(s.id)[i] = s.currentLevel;
    }
  }

  // Summarise the behavioural outcome, because these numbers are the actual
  // hypothesis test: did the ecosystem produce an irregular, gated, sparse event
  // stream rather than a metronome?
  const bySource = {};
  for (const [id, curve] of curves) {
    let min = Infinity, max = -Infinity, sum = 0;
    for (const v of curve) { if (v < min) min = v; if (v > max) max = v; sum += v; }
    bySource[id] = {
      meanLevel: Number((sum / curve.length).toFixed(4)),
      minLevel: Number(min.toFixed(4)),
      maxLevel: Number(max.toFixed(4)),
      range: Number((max - min).toFixed(4)),
    };
  }

  return {
    environment: env,
    events,
    levelCurves: curves,
    eventCounts: counts,
    bedLevels: bySource,
    stats: {
      totalEvents: events.length,
      perSource: Object.fromEntries(counts),
      steps,
    },
  };
}

/**
 * Render a simulated environment to a stereo buffer.
 */
export function renderLiving(spec, { duration, seed = 0, sampleRate = 48000, bank = null, targetDb = -22 } = {}) {
  const sim = simulate(spec, { duration, seed, sampleRate });
  const room = sim.environment.room;
  const n = Math.round(duration * sampleRate);

  const bus = new AudioBuffer(2, n, sampleRate);
  const rng = new Rng(deriveSeed(seed, `render:${spec.id}`));

  // ---- beds -------------------------------------------------------------
  // A bed is rendered by its material when one is bound, otherwise by the
  // generic drifting noise layer. Either way the simulated level curve is
  // applied on top, so the bed follows the ecosystem's decisions.
  const bedMeta = {};
  const unbound = [];
  for (const s of sim.environment.beds()) {
    let layer;
    const materialName = s.procedural;
    if (materialName) {
      const make = BED_MATERIALS[materialName];
      if (!make) {
        unbound.push({ source: s.id, reason: `unknown bed material "${materialName}"` });
        continue;
      }
      layer = make(duration, sampleRate, Number(deriveSeed(seed, `mat:${spec.id}:${s.id}`) & 0xffffffffn), {
        gainDb: s.behaviour.gainDb,
      });
    } else {
      const colour = s.behaviour.colour?.type ?? "pink";
      layer = renderBedLayer(duration, sampleRate, {
        colour,
        gainDb: s.behaviour.gainDb,
        lowpass: s.behaviour.colour?.lowpass ?? 9000,
        highpass: s.behaviour.colour?.highpass ?? 55,
        driftDepth: s.behaviour.driftDepth,
        driftRate: s.behaviour.driftRate,
        width: 0.55,
        brightnessDrift: 0.35,
        seed: Number(deriveSeed(seed, `bed:${spec.id}:${s.id}`) & 0xffffffffn),
        cutoff: s.behaviour.colour?.lowpass ?? 9000,
      });
    }

    const curve = sim.levelCurves.get(s.id);
    applyLevelCurve(layer, curve, SIM_STEP, s.behaviour.gainDb);
    applyBedDistance(layer, s.position, room, sampleRate);

    const panAngle = ((clamp(s.position.x, -1, 1) + 1) * Math.PI) / 4;
    const gl = Math.cos(panAngle) * Math.SQRT2;
    const gr = Math.sin(panAngle) * Math.SQRT2;
    for (let i = 0; i < n; i++) {
      bus.channels[0][i] += layer.channels[0][i] * gl;
      bus.channels[1][i] += layer.channels[1][i] * gr;
    }

    bedMeta[s.id] = {
      material: materialName ?? "generic_drift",
      synthetic: !!s.synthetic,
      gainDb: s.behaviour.gainDb,
      position: s.position,
      levelRange: sim.bedLevels[s.id]?.range ?? 0,
    };
  }

  // ---- punctual events --------------------------------------------------
  // Events are placed at the sample index the simulation produced. Occlusion is
  // recomputed from the room and the source's distance so a single event is
  // judged consistently, rather than inheriting a transient simulation value.
  let placed = 0;
  const eventGaps = [];
  for (const ev of sim.events) {
    const src = sim.environment.source(ev.sourceId);
    if (!src) continue;

    let audio = null;

    // Resolution order: an explicit soundbank id, then a procedural generator.
    // A source bound to neither is skipped and counted, so gaps stay visible.
    if (src.sound && bank && bank.has(src.sound)) {
      const variants = bank.variantCount(src.sound);
      const vi = variants > 0 ? ev.variant % variants : 0;
      audio = bank.loadVariant(src.sound, vi, sampleRate);
      // A punctual source needs a short usable sound: long recordings are
      // truncated to the source's tail so one event does not smear across the
      // whole scene.
      const maxSec = Math.max(0.2, (src.behaviour.tailSec || 1.2) * 1.3);
      if (audio.duration > maxSec) audio = sliceBuffer(audio, 0, Math.round(maxSec * sampleRate));
    } else if (src.procedural && PROCEDURAL_SOURCES[src.procedural]) {
      const make = PROCEDURAL_SOURCES[src.procedural];
      const len = Math.max(0.12, Math.min(6, (src.behaviour.tailSec || 0.6) * 1.2));
      audio = make(len, sampleRate, Number(deriveSeed(seed, `ev:${src.id}:${ev.variant}`) & 0xffffffffn),
        { gainDb: 0 });
    } else {
      eventGaps.push({ source: src.id, reason: "no audio bound" });
      continue;
    }
    if (!audio) continue;

    placeEvent(bus, audio, ev.at * sampleRate, sampleRate, {
      room,
      distance: ev.distance,
      pan: ev.pan,
      gainDb: src.behaviour.gainDb + (ev.velocity - 0.7) * 4,
      occlusion: sim.environment._occlusionFor(src),
    });
    placed++;
  }

  // ---- room -------------------------------------------------------------
  applyRoom(bus, sampleRate, room);

  // ---- level ------------------------------------------------------------
  // The ecosystem's absolute gains are arbitrary relative to each other; what
  // matters is that the scene lands at a usable level and keeps its internal
  // balance. A single transparent trim is applied, never compression: the
  // dynamic shape of the scene is the whole point here.
  const trim = normaliseLevel(bus, targetDb);

  // Room tails are part of the scene: fade only the very edges so the reverb is
  // not chopped off mid-decay.
  const fi = Math.min(n, Math.round(0.35 * sampleRate));
  const fo = Math.min(n, Math.round(0.9 * sampleRate));
  for (let c = 0; c < 2; c++) {
    const ch = bus.channels[c];
    for (let i = 0; i < fi; i++) ch[i] *= i / fi;
    for (let i = 0; i < fo; i++) ch[n - 1 - i] *= i / fo;
  }

  return {
    audio: bus,
    simulation: sim,
    meta: {
      environment: spec.id,
      title: spec.title,
      duration,
      seed,
      sampleRate,
      room,
      beds: bedMeta,
      eventsPlaced: placed,
      eventsSimulated: sim.events.length,
      eventCounts: sim.stats.perSource,
      gaps: [...unbound, ...eventGaps],
      level: trim,
    },
  };
}

/** Apply a simulated level curve as a smoothed per-sample gain. */
function applyLevelCurve(layer, curve, stepSec, gainDb) {
  if (!curve || curve.length === 0) return;
  const n = layer.length;
  const sr = layer.sampleRate;
  const stepSamples = stepSec * sr;
  // Smooth the curve with a one-pole so the gain does not step at plot rate.
  const smooth = 1 - Math.exp(-1 / (0.08 * sr));
  let g = curve[0];
  for (let i = 0; i < n; i++) {
    const ci = Math.min(curve.length - 1, Math.floor(i / stepSamples));
    g += (curve[ci] - g) * smooth;
    const gain = g / Math.max(0.05, curve[0] || 1);
    layer.channels[0][i] *= gain;
    layer.channels[1][i] *= gain;
  }
}

/** Distance and enclosure shaping for a whole bed layer. */
function applyBedDistance(layer, position, room, sampleRate) {
  const d = clamp(position.y, 0, 1);
  const cut = 18000 * Math.pow(0.3, d) * (1 - 0.3 * room.enclosure);
  if (cut < 19000) {
    for (let c = 0; c < 2; c++) {
      const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(350, cut), 0.7);
      f.processInPlace(layer.channels[c]);
    }
  }
  const g = 1 / (1 + 1.6 * d * d);
  layer.scale(g);
}

/** Convenience: render a named living environment. */
export function renderLivingByName(id, opts = {}) {
  return renderLiving(getLivingEnvironment(id), opts);
}

/** Copy a time range of a buffer into a new buffer. */
function sliceBuffer(buf, startFrame, endFrame) {
  const s = Math.max(0, Math.floor(startFrame));
  const e = Math.min(buf.length, Math.floor(endFrame));
  const len = Math.max(0, e - s);
  const out = new AudioBuffer(buf.numberOfChannels, len, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    out.channels[c].set(buf.channels[c].subarray(s, s + len));
  }
  return out;
}

/**
 * Bring a scene to a target RMS with one gain, then guarantee headroom.
 *
 * This is deliberately not a compressor. The dynamic range of an environment —
 * the quiet stretches and the events that punctuate them — is the thing being
 * evaluated, so it must survive the render intact. Only the rare peak that would
 * exceed the ceiling is reduced, and only by the amount needed.
 */
function normaliseLevel(bus, targetDb, ceilingDb = -1.5) {
  const rms = bus.rms();
  if (!(rms > 1e-9)) return { gainDb: 0, peakTrimDb: 0 };

  const target = Math.pow(10, targetDb / 20);
  let gain = target / rms;
  bus.scale(gain);
  const gainDb = 20 * Math.log10(gain);

  // Peak ceiling: scale the whole scene down if any single sample would clip.
  // A limiter would squash the bursts, which are exactly what should stay loud.
  const ceiling = Math.pow(10, ceilingDb / 20);
  const peak = bus.peak();
  let peakTrimDb = 0;
  if (peak > ceiling) {
    const trim = ceiling / peak;
    bus.scale(trim);
    peakTrimDb = 20 * Math.log10(trim);
  }
  return { gainDb: Number(gainDb.toFixed(2)), peakTrimDb: Number(peakTrimDb.toFixed(2)) };
}
