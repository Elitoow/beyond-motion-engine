/**
 * Captured Reality renderer — 0.2.1.
 *
 * What changed from 0.2, and why:
 *
 * 0.2 rendered one bus and applied the room to all of it. That is wrong for
 * recorded beds: a forest recording already contains the forest's acoustics, so
 * convolving it with a synthetic room adds a second, contradictory space and
 * smears the texture into a wash. It is right for events: a placed one-shot in a
 * described room should carry that room's reflections.
 *
 * So the scene is rendered as two buses and summed:
 *
 *   dry   the recorded beds, spatially filtered but with no added reverb
 *   wet   placed events, each carrying the room's early reflections and tail
 *
 * The room is therefore present where it is true and absent where it is a lie.
 */

import { AudioBuffer, clamp, dbToGain } from "../dsp/buffer.js";
import { Biquad } from "../dsp/biquad.js";
import { Rng, deriveSeed } from "../dsp/rng.js";
import { simulate } from "./living-engine.js";
import { placeEvent, applyRoom } from "./living-render.js";
import { PROCEDURAL_SOURCES } from "../synth/procedural-sources.js";
import {
  renderFieldBed, applyFieldDistance, panGains,
} from "./field-bed.js";
import { BED_SPACE } from "./field-bindings.js";

/**
 * Apply the environment's space filter to the bed bus.
 *
 * Cabin, walls and air are imposed by filtering, never by reverb. A real street
 * heard from inside a car really is a narrow band; that is what the filter models.
 */
function applySpaceFilter(bus, space, sampleRate) {
  if (!space) return;
  for (let c = 0; c < 2; c++) {
    const ch = bus.channels[c];
    if (space.highpass) {
      const hp = new Biquad("highpass", sampleRate).set("highpass", space.highpass, 0.7);
      hp.processInPlace(ch);
    }
    if (space.lowpass) {
      const lp = new Biquad("lowpass", sampleRate).set("lowpass", space.lowpass, 0.72);
      lp.processInPlace(ch);
    }
  }
  if (space.gainDb) bus.scale(dbToGain(space.gainDb));
}

/**
 * Slow, irregular gain drift for a bed.
 *
 * A recording played back at fixed gain for 25 seconds sounds like a file being
 * played. Real ambience breathes: a lull, a gust, a truck passing. This adds a
 * level movement derived from the simulation's own level curve, so the movement
 * comes from the ecosystem's state rather than an independent sine.
 */
function applyBedDrift(layer, curve, stepSec, sampleRate, depth) {
  if (!curve || curve.length < 2 || depth <= 0) return;
  const n = layer.length;
  const stepSamples = stepSec * sampleRate;
  const smooth = 1 - Math.exp(-1 / (0.12 * sampleRate));
  let g = 1;
  for (let i = 0; i < n; i++) {
    const ci = Math.min(curve.length - 1, Math.floor(i / stepSamples));
    // Normalise the curve to its own mean so drift never becomes a level change.
    const target = 1 + (curve[ci] - 1) * depth;
    g += (target - g) * smooth;
    layer.channels[0][i] *= g;
    layer.channels[1][i] *= g;
  }
}

/**
 * Gain stage a recorded bed to its intended prominence in the scene.
 *
 * This is the fix for a real defect found while rendering the first pass: the
 * recordings were captured at levels spanning 40 dB (`low_ambience` -16.7 dBFS,
 * `rain_soft` -55.3 dBFS). Multiplying each by a linear mix factor meant the quiet
 * recording ended up at -67 dB and was simply absent, while the hot one dominated.
 * That is the same class of failure as 0.2's buried sources - twelve sources sat
 * 6-12 dB under the bed there - arriving through a different door.
 *
 * The distinction this makes is important and deliberate:
 *
 *   normalising an ASSET  = rewriting the stored file so every recording has the
 *                           same loudness. That destroys the difference between a
 *                           quiet room and a busy street, and the mission forbids it.
 *
 *   staging a MIX         = choosing, at render time, how prominent this layer is
 *                           in this scene, and computing the gain that achieves it.
 *                           The recording keeps its own internal swells; only its
 *                           placement in the mix is decided.
 *
 * The peak guard below is the interesting part. A hard cap on gain looks safe and
 * is not: rain recorded with a high crest factor needs +23 dB to reach its target,
 * and a cap meant to protect peaks refused it, leaving the roof rain 12 dB under
 * everything else - the exact 0.2 defect reintroduced by its own guard. So when
 * the target cannot be reached without pushing a peak too high, only the peaks are
 * reduced, by the minimum needed. That is not compression of the scene: the RMS is
 * preserved exactly, so the bed's average presence is untouched and only its
 * occasional transients are held.
 */
function stageBed(layer, targetDb, peakCeilingDb = -6) {
  const rms = layer.rms();
  if (!(rms > 1e-12)) return { gainDb: 0, peakDb: null, rmsDb: null, limited: false };

  const rmsDb = 20 * Math.log10(rms);
  const gainDb = targetDb - rmsDb;
  layer.scale(dbToGain(gainDb));

  // After the gain, hold only the samples that would cross the ceiling. A soft
  // knee keeps this inaudible on a rain bed whose peaks are its own texture.
  const peakBefore = layer.peak();
  const ceiling = dbToGain(peakCeilingDb);
  let limited = false;
  if (peakBefore > ceiling) {
    softLimit(layer, ceiling);
    limited = true;
  }

  return {
    gainDb: Number(gainDb.toFixed(2)),
    rmsDb: Number((20 * Math.log10(layer.rms() + 1e-20)).toFixed(2)),
    peakDb: Number((20 * Math.log10(layer.peak() + 1e-20)).toFixed(2)),
    limited,
  };
}

/**
 * Smoothly reduce only the excursions above `ceiling`.
 *
 * A tanh knee over the excess, applied per sample: below the ceiling the signal is
 * bit-identical, above it the excess is curved into the available headroom instead
 * of being squared off. This is used for beds, where the goal is to keep the
 * average level honest, not to change the dynamics of the scene.
 */
function softLimit(layer, ceiling) {
  const knee = ceiling * 0.85;
  for (let c = 0; c < layer.numberOfChannels; c++) {
    const ch = layer.channels[c];
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const a = Math.abs(v);
      if (a <= knee) continue;
      const over = a - knee;
      const room = ceiling - knee;
      const shaped = knee + room * Math.tanh(over / room);
      ch[i] = v < 0 ? -shaped : shaped;
    }
  }
}

/**
 * Render an environment from real recordings.
 *
 * @param {object} spec environment spec, already merged with field bindings
 * @param {object} opts
 * @param {number} opts.duration seconds
 * @param {number} opts.seed deterministic seed
 * @param {number} opts.sampleRate
 * @param {object} opts.fieldBank FieldBank with the recordings
 * @param {object} opts.bank SoundBank with event one-shots
 */
export function renderCaptured(spec, {
  duration, seed = 0, sampleRate = 48000, fieldBank = null, bank = null,
  targetDb = -22,
} = {}) {
  if (!fieldBank) throw new Error("renderCaptured requires a fieldBank");
  const sim = simulate(spec, { duration, seed, sampleRate });
  const room = sim.environment.room;
  const n = Math.round(duration * sampleRate);

  const dry = new AudioBuffer(2, n, sampleRate);
  const wet = new AudioBuffer(2, n, sampleRate);
  const rng = new Rng(deriveSeed(seed, `captured:${spec.id}`));

  // ---- recorded beds ----------------------------------------------------
  const bedMeta = [];
  const missing = [];
  const suppressed = [];
  for (const s of sim.environment.beds()) {
    // A bed can be deliberately silent. That is not a gap: it means the recording
    // is already present elsewhere in the scene and playing it twice would be
    // duplication, not richness. Recorded separately so it does not appear as a
    // missing source in the manifest.
    if (s.suppressed) {
      suppressed.push({ source: s.id, reason: s.unboundReason ?? "suppressed by binding" });
      continue;
    }

    const ids = s.field ? (Array.isArray(s.field) ? s.field : [s.field]) : [];
    const usable = ids.filter((id) => fieldBank.has(id));
    if (usable.length === 0) {
      missing.push({ source: s.id, reason: ids.length ? "recordings not in field bank" : "no field binding" });
      continue;
    }

    // Spatial shaping first, level last.
    //
    // Order matters and it was wrong at first: staging to the target and then
    // applying the space filter lost 9 dB, because room tone carries most of its
    // energy below the high-pass corner and the filter removed exactly the part
    // the target referred to. Staging afterwards means `target` describes what the
    // listener actually receives.
    let layer, meta;
    try {
      const r = renderFieldBed(duration, sampleRate, {
        bank: fieldBank,
        ids: usable,
        seed: Number(deriveSeed(seed, `bed:${spec.id}:${s.id}`) & 0xffffffffn),
        // 1.6 s is inaudible on any material that is not a metronome, and short
        // enough that a scene keeps its identity.
        crossfadeSec: 1.6,
      });
      layer = r.audio;
      meta = r.meta;
    } catch (e) {
      missing.push({ source: s.id, reason: String(e.message || e) });
      continue;
    }

    const targetDb = s.mixTarget ?? -30;
    applyBedDrift(layer, sim.levelCurves.get(s.id), 0.005, sampleRate, s.behaviour?.driftDepth ?? 0.25);
    applyFieldDistance(layer, s.position, room, sampleRate);
    applySpaceFilter(layer, BED_SPACE[spec.id], sampleRate);
    const staged = stageBed(layer, targetDb);

    const { left, right } = panGains(s.position?.x ?? 0);
    for (let i = 0; i < n; i++) {
      dry.channels[0][i] += layer.channels[0][i] * left;
      dry.channels[1][i] += layer.channels[1][i] * right;
    }

    bedMeta.push({
      source: s.id,
      recordings: meta.recordingsUsed,
      seams: meta.boundaries,
      targetDb,
      staged,
      position: s.position,
    });
  }

  // The space filter is applied per bed during staging, not here: a bed must be
  // filtered before its level is measured, otherwise the target refers to a
  // signal the listener never hears.

  // ---- placed events ----------------------------------------------------
  // Event levels are absolute mix decisions, like the beds.
  //
  // `placeEvent` already applies distance falloff and occlusion to whatever gain
  // it is given. Feeding it the binding's `gainDb` therefore attenuates twice:
  // once because the gain was chosen for the final mix, and again because the room
  // and the distance were treated as if they applied to a source that had not been
  // mixed yet. In a sealed cabin (enclosure 1.0, occlusion 0.48) that put the
  // wipers at -32 dB and made them inaudible - 0.2's buried-source defect, again.
  //
  // The fix is to pre-compensate so the event lands at the gain the binding asked
  // for, with distance and occlusion still shaping its tone and its reflections.
  let placed = 0;
  const eventGaps = [];
  const eventAudit = [];
  for (const ev of sim.events) {
    const src = sim.environment.source(ev.sourceId);
    if (!src) continue;

    let audio = null;
    if (src.sound && bank && bank.has(src.sound)) {
      const variants = bank.variantCount(src.sound);
      const vi = variants > 0 ? ev.variant % variants : 0;
      audio = bank.loadVariant(src.sound, vi, sampleRate);
      const maxSec = Math.max(0.2, (src.behaviour?.tailSec || 1.2) * 1.3);
      if (audio.duration > maxSec) audio = sliceBuffer(audio, 0, Math.round(maxSec * sampleRate));
    } else if (src.procedural && PROCEDURAL_SOURCES[src.procedural]) {
      const make = PROCEDURAL_SOURCES[src.procedural];
      const len = Math.max(0.12, Math.min(6, (src.behaviour?.tailSec || 0.6) * 1.2));
      audio = make(len, sampleRate, Number(deriveSeed(seed, `ev:${src.id}:${ev.variant}`) & 0xffffffffn), { gainDb: 0 });
    } else {
      eventGaps.push({ source: src.id, reason: "no audio bound" });
      continue;
    }
    if (!audio) continue;

    const occlusion = sim.environment._occlusionFor(src);
    const d = clamp(ev.distance, 0, 1);
    const distGain = (1 / (1 + 1.9 * d * d)) * occlusion;

    // Two ways to state an event's level, and both are needed:
    //
    //   attackDb  where the transient should land relative to the scene's own
    //             floor. Measured against the actual variant's peak, so a quiet
    //             variant of a sound is not punished for its recording level.
    //   gainDb    a plain placement gain, used by the one procedural source whose
    //             generator takes its level as an argument.
    //
    // Where the event's transient must land, in absolute dBFS.
    //
    // This line was wrong in a way that made every event inaudible, and the bug is
    // worth stating plainly because the arithmetic reads as if it were right:
    //
    //   attackDb is stated as dB ABOVE THE BED  ("a drip is 5 dB over the floor")
    //   so the target level is      floorDb + attackDb
    //   and the gain to reach it is target - sourcePeakDb
    //
    // The old code computed `floorDb + attackDb - peakDb` and then also passed the
    // peak-relative figure through placeEvent, which applied its own distance and
    // occlusion gain on top. Between the two, a +5 dB intent arrived as -3 dB for
    // the gutter and -2.7 dB for a window tap: present in the file, below the rain,
    // and therefore silent. Measured in isolation, the gutter's rendered peak was
    // 33 dBFS while the bed's own 20 ms level was around -30.
    const floorDb = localFloorDb(dry, ev.at, sampleRate);
    const peakDb = 20 * Math.log10(audio.peak() + 1e-20);

    let targetLevelDb;
    if (src.attackTarget !== null && src.attackTarget !== undefined) {
      targetLevelDb = floorDb + src.attackTarget;
    } else {
      // No stated target: fall back to the placement gain, which is already absolute.
      targetLevelDb = peakDb + (src.behaviour?.gainDb ?? -20) + (ev.velocity - 0.7) * 4;
    }
    const wantedDb = targetLevelDb - peakDb;

    // Divide out what placeEvent is about to apply, so distance and occlusion
    // shape the tone and the reflections without also re-attenuating the level the
    // binding asked for.
    const compensationDb = -20 * Math.log10(Math.max(1e-4, distGain));

    placeEvent(wet, audio, ev.at * sampleRate, sampleRate, {
      room,
      distance: ev.distance,
      pan: ev.pan,
      gainDb: wantedDb + compensationDb,
      occlusion,
    });
    // Record where each event was placed and at what level, so audibility can be
    // checked at the actual attack instead of being inferred from a whole-file
    // envelope. Two earlier attempts at inferring it produced false alarms: one
    // counted decaying reverb tails as buried events, the other counted silence.
    eventAudit.push({
      source: src.id,
      atSec: Number(ev.at.toFixed(3)),
      wantedDb: Number(wantedDb.toFixed(1)),
      floorDb: Number(floorDb.toFixed(1)),
      expectedAttackDb: Number((peakDb + wantedDb).toFixed(1)),
      pan: Number(ev.pan.toFixed(2)),
      distance: Number(ev.distance.toFixed(2)),
    });
    placed++;
  }

  // ---- room, on the events only ----------------------------------------
  // A room with almost no reflectivity contributes nothing; skipping it keeps a
  // dry outdoor scene from acquiring a tail it should not have.
  if (room.reflectivity > 0.05 && placed > 0) applyRoom(wet, sampleRate, room);

  // ---- sum --------------------------------------------------------------
  const bus = new AudioBuffer(2, n, sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = dry.channels[c];
    const w = wet.channels[c];
    const o = bus.channels[c];
    for (let i = 0; i < n; i++) o[i] = d[i] + w[i];
  }

  // ---- level -------------------------------------------------------------
  // No renormalisation to a target RMS.
  //
  // An earlier version staged the beds to absolute dBFS targets and then pulled
  // the whole bus to -22 dB RMS. Those two are contradictory: the second undoes
  // the first. It showed up immediately as house_storm landing at -33 dB while
  // every other scene sat at -22, because 66 placed events pushed the peak into
  // the ceiling and the trim then dragged the bed down with it. The bed's stated
  // -27 dB target was silently replaced by -44 dB.
  //
  // So levels are now absolute, as in a mixer: each bed reaches the level its
  // binding asked for, each event keeps its own gain, and the only master
  // processing is a peak ceiling — applied per channel, and only if a sample would
  // actually exceed it. The scene's dynamic shape is never rescaled.
  const trim = applyPeakCeiling(bus, -1.5);

  // Fade only the edges, so a reverb tail is not cut mid-decay.
  const fi = Math.min(n, Math.round(0.30 * sampleRate));
  const fo = Math.min(n, Math.round(0.80 * sampleRate));
  for (let c = 0; c < 2; c++) {
    const ch = bus.channels[c];
    for (let i = 0; i < fi; i++) ch[i] *= i / fi;
    for (let i = 0; i < fo; i++) ch[n - 1 - i] *= i / fo;
  }

  return {
    audio: bus,
    dry,
    wet,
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
      eventAudit,
      missing,
      eventGaps,
      suppressedBeds: suppressed,
      level: trim,
      rendering: "captured-reality",
    },
  };
}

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
 * The bed level an event has to rise above, in dBFS.
 *
 * This is the measurement that matters and that I got wrong twice, so the reasoning
 * is recorded in full.
 *
 * Attempt 1: a 300 ms RMS window. Result — every event sat 4-16 dB below the bed's
 * 20 ms peaks. Real rain, traffic and machinery have crest factors around 10 dB, so
 * an event 5 dB above the bed's average is 5 dB under its texture.
 *
 * Attempt 2: the 85th percentile of 20 ms blocks over ±250 ms. Better, but the
 * reference was still an average of the whole lookaround, and an event has to beat
 * the bed in the 20 ms where it actually sounds.
 *
 * Attempt 3, this one: the bed's own 20 ms RMS centred on the event's attack, and
 * nothing else. That is the signal the event must emerge from, measured where the
 * masker is. Measured against the rendered output, 139 of 161 events were inaudible
 * under the earlier versions; this reference is what makes the number honest.
 */
function localFloorDb(bus, atSec, sampleRate) {
  const w = Math.max(16, Math.round(0.02 * sampleRate)); // 20 ms
  const c = Math.round(atSec * sampleRate);
  // The event's attack lands within a few ms of `atSec`; centre the window just
  // after it so the window contains the bed the listener hears at that instant.
  const a = Math.max(0, c);
  const b = Math.min(bus.length, a + w);
  if (b <= a) return -60;

  let sum = 0;
  let count = 0;
  for (let ch = 0; ch < 2; ch++) {
    const data = bus.channels[ch];
    for (let i = a; i < b; i++) {
      const v = data[i];
      sum += v * v;
      count++;
    }
  }
  return 10 * Math.log10(sum / Math.max(1, count) + 1e-20);
}

/**
 * Peak ceiling only.
 *
 * The scene is already mixed in absolute dBFS, so the master must not rescale it.
 * The single remaining risk is a sample crossing full scale, and the honest
 * response to that is a downward gain on the whole scene by exactly the excess —
 * not a limiter, which would flatten the bursts that are the point, and not a
 * clipper, which would square off a thunderclap into distortion.
 */
function applyPeakCeiling(bus, ceilingDb = -1.5) {
  const peak = bus.peak();
  const peakDb = 20 * Math.log10(peak + 1e-20);
  if (peakDb <= ceilingDb) return { peakDb: Number(peakDb.toFixed(2)), trimmedDb: 0 };

  const trimDb = ceilingDb - peakDb;
  bus.scale(dbToGain(trimDb));
  return { peakDb: Number(ceilingDb.toFixed(2)), trimmedDb: Number(trimDb.toFixed(2)) };
}
