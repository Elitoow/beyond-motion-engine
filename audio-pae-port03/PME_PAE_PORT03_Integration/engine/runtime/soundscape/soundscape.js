/**
 * Soundscape generator: environment recipe -> concrete layers.
 *
 * Deterministic for a given seed. The design goals are the ones that separate
 * "ambience" from "a loop playing":
 *   - beds tile with real crossfades instead of hard cuts
 *   - variants rotate, so the same rain sample is not heard twice in a row
 *   - events are Poisson-distributed in time and jittered in pan/distance
 *   - density, intensity, movement and perspective each act on a different
 *     property (event rate, gain, modulation depth, filtering) rather than all
 *     collapsing into one volume control
 */

import { Rng } from "../dsp/rng.js";
import { getEnvironment } from "./environments.js";

/** Pick a variant index that differs from the previous one when possible. */
function nextVariant(rng, count, previous) {
  if (count <= 1) return 0;
  let idx = rng.int(0, count - 1);
  if (idx === previous) idx = (idx + 1 + rng.int(0, count - 2)) % count;
  return idx;
}

/**
 * Tile a looping asset across the full duration with equal-power crossfades.
 * If the asset is shorter than the window, repeat; if longer, take a window.
 */
function tileLoop(rng, { soundId, variantCount, assetDuration, startTime, duration,
  fadeIn, fadeOut, crossfade = 1.6, gainDb, pan, distance, lowpass }) {
  const clips = [];
  const usable = Math.max(0.25, Math.min(assetDuration, duration));
  // Overlap successive copies by `crossfade` so there is never a seam.
  const step = Math.max(0.5, usable - crossfade);
  let t = startTime;
  let prevVariant = -1;
  let index = 0;
  const end = startTime + duration;
  while (t < end - 0.01 && clips.length < 200) {
    const variant = nextVariant(rng, variantCount, prevVariant);
    prevVariant = variant;
    const thisDur = Math.min(usable, end - t);
    if (thisDur <= 0.05) break;
    clips.push({
      kind: "clip",
      sound: soundId,
      variant,
      time: t,
      duration: thisDur,
      gainDb: gainDb + rng.float(-0.6, 0.6),
      pan: Math.max(-1, Math.min(1, (pan ?? 0) + rng.float(-0.06, 0.06))),
      distance,
      lowpass,
      fadeIn: index === 0 ? fadeIn : crossfade,
      fadeOut: t + thisDur >= end - 0.05 ? fadeOut : crossfade,
      loop: true,
      layer: "ambience",
    });
    t += step;
    index++;
  }
  return clips;
}

/**
 * Place one-shot events with a Poisson process.
 */
function placeEvents(rng, { soundId, perMinute, startTime, duration, gainDb,
  distance, panRange, intensityScale = 1, densityScale = 1, fade = 0.05 }) {
  const events = [];
  const rate = (perMinute / 60) * Math.max(0.01, densityScale) * Math.max(0.05, intensityScale);
  const meanGap = 1 / rate;
  let t = startTime + rng.float(0, meanGap);
  const end = startTime + duration;
  while (t < end && events.length < 500) {
    events.push({
      kind: "clip",
      sound: soundId,
      variant: rng.int(0, 999),
      time: t,
      duration: null,
      gainDb: gainDb + rng.float(-2.5, 2.5),
      pan: rng.float(panRange[0], panRange[1]),
      distance: Math.max(0, Math.min(1, distance + rng.float(-0.12, 0.12))),
      fadeIn: 0.01,
      fadeOut: fade,
      loop: false,
      layer: "ambience",
      event: true,
    });
    t += Math.max(0.15, -Math.log(Math.max(1e-9, rng.next())) * meanGap);
  }
  return events;
}

/**
 * Build the layer list for an environment.
 * @returns {{clips: object[], beds: object[], meta: object}}
 */
export function buildSoundscape({
  type, perspective = "exterior", intensity = 0.5, density = 0.5,
  distance = 0.4, movement = 0.3, duration = 20, seed = 0, startTime = 0,
} = {}) {
  const env = getEnvironment(type);
  const rng = new Rng(seed);
  const view = perspective === "interior" ? env.interior : env.exterior;

  const clips = [];
  const beds = [];

  // ---- looping beds ----
  for (const layer of env.loops) {
    // Layer weight controls presence, not just level: at low intensity only the
    // dominant bed survives, which is what a quieter place actually sounds like.
    if (layer.weight < 0.9 && rng.next() > 0.35 + intensity * 0.65) continue;
    const variantCount = layer.variantCount || 2;
    const assetDuration = layer.assetDuration || 30;
    clips.push(...tileLoop(rng.fork(`loop:${layer.sound}`), {
      soundId: layer.sound,
      variantCount,
      assetDuration,
      startTime,
      duration,
      fadeIn: 2.0,
      fadeOut: 2.5,
      crossfade: 1.8,
      gainDb: layer.gainDb + (intensity - 0.5) * 3,
      pan: 0,
      distance: Math.max(0, Math.min(1, layer.distance + distance * 0.3)),
      lowpass: Math.min(layer.lowpass, view.lowpass),
    }));
  }

  // ---- procedural beds ----
  for (const bed of env.synth) {
    if (bed.weight < 0.9 && rng.next() > 0.3 + intensity * 0.7) continue;
    beds.push({
      kind: "bed",
      generator: bed.generator,
      time: startTime,
      duration,
      gainDb: bed.gainDb + (intensity - 0.5) * 4,
      lowpass: Math.min(bed.lowpass, view.lowpass),
      movement,
      layer: "ambience",
    });
  }

  // ---- events ----
  for (const ev of env.events) {
    const n = placeEvents(rng.fork(`ev:${ev.sound}`), {
      soundId: ev.sound,
      perMinute: ev.perMinute,
      startTime,
      duration,
      gainDb: ev.gainDb,
      distance: Math.max(0, Math.min(1, ev.distance + distance * 0.25 + view.eventDistance)),
      panRange: ev.pan,
      intensityScale: 0.4 + intensity * 1.2,
      densityScale: 0.4 + density * 1.2,
    });
    clips.push(...n);
  }

  // Order by time so the renderer can stream them in a predictable order.
  clips.sort((a, b) => a.time - b.time);

  return {
    clips,
    beds,
    meta: {
      type, perspective, intensity, density, distance, movement,
      reverb: view.reverb ?? env.reverb,
      lowpass: view.lowpass,
      clipCount: clips.length,
      bedCount: beds.length,
    },
  };
}
