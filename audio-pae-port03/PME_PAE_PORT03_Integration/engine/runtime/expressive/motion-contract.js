/**
 * Motion-to-Sound Contract — the interface the Delta calls.
 *
 * Section 2 asks for something broader than the ART-A01 gesture: an event arrives with
 * the identity of the object, the type of action, the contact frame, the material, the
 * intensity, the speed, the position and the artistic intent. That is a lot more than
 * `{gesture, atSample}`, and the extra fields have to do real work rather than being
 * carried along.
 *
 * What each field actually changes:
 *
 *   objectId    identifies WHICH thing moved, so two footfalls on two objects can be
 *               told apart in the timeline and mixed differently
 *   action      maps to a gesture; the only field that selects a sound
 *   frame       at 24 fps, converted to samples exactly — a frame is 2000 samples at
 *               48 kHz, so this is arithmetic, not approximation
 *   material    narrows the bank where the gesture distinguishes material
 *   intensity   loudness and length
 *   speed       pitch and length
 *   position    pan and distance
 *   intent      whether the event should exist at all
 *
 * THE REFUSAL THAT MATTERS
 *
 * `intent` can be `silent`, and when it is, no sound is produced. Section 3 of the
 * mission asks for a version of the film that "prioritises silence, music and only
 * the relevant events". That is only possible if the contract can say no. A contract
 * that always answers with a sound cannot express restraint.
 */

import { MOTION_GESTURES, motionToSound, validateMotion } from "./acoustic-motion.js";

/** Frames per second the Delta delivers. Stated, not inferred. */
export const DEFAULT_FPS = 24;

/**
 * Convert a frame index to a sample index at a given rate.
 *
 * Exact by construction: frame 7 at 24 fps and 48 kHz is
 * `Math.round(7 * 48000 / 24)` = 14000. No accumulator, no drift, no wall clock.
 */
export function frameToSample(frame, fps = DEFAULT_FPS, sampleRate = 48000) {
  if (!Number.isFinite(frame)) throw new TypeError(`frame must be a number, got ${frame}`);
  if (!Number.isFinite(fps) || fps <= 0) throw new RangeError(`fps must be positive, got ${fps}`);
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError(`sampleRate must be positive, got ${sampleRate}`);
  }
  return Math.round((frame * sampleRate) / fps);
}

/** The inverse, for reporting. */
export function sampleToFrame(sample, fps = DEFAULT_FPS, sampleRate = 48000) {
  return (sample * fps) / sampleRate;
}

/**
 * The artistic intents a motion may declare.
 *
 * `silent` exists because restraint is a decision, not an absence. `essential` and
 * `supporting` differ in level: an essential event is part of the story, a supporting
 * one is texture that may be dropped when the mix is crowded.
 */
export const INTENTS = {
  essential: { gainDb: 0, note: "the action is the story; never drop it" },
  supporting: { gainDb: -4, note: "texture; may be dropped when crowded" },
  accent: { gainDb: +2, note: "punctuation; used sparingly" },
  silent: { gainDb: null, note: "no sound: restraint is a decision" },
};

/** Actions the Delta may name, mapped to the engine's gestures. */
export const ACTIONS = {
  foot_contact: "footstep",
  body_land: "landing",
  object_hit: "collision",
  wheel_spin: "rotation_start",
  door_move: "door",
  reveal: "discovery",
  object_drag: "object_move",
  // Braking has its own gesture. ART-A01.3 mapped it to rotation_start because nothing
  // else existed, which made a vehicle slowing down sound like a mechanism starting up:
  // the right material, the wrong meaning.
  decelerate: "decelerate",
  // Names the Delta may use that mean the same thing. Accepted rather than rejected,
  // because a silent mismatch between two vocabularies is how a contract quietly
  // stops working.
  walk: "footstep",
  step: "footstep",
  land: "landing",
  jump_land: "landing",
  collide: "collision",
  impact: "collision",
  wheel_start: "rotation_start",
  door_open: "door",
  door_close: "door",
  found: "discovery",
  pickup: "discovery",
  drag: "object_move",
  place: "object_move",
  park: "collision",
};

/**
 * Validate one motion event from the Delta.
 *
 * Every problem is reported at once, and every field that is optional but absent is
 * named so the author knows what the engine assumed.
 */
export function validateMotionEvent(ev, { fps = DEFAULT_FPS, sampleRate = 48000 } = {}) {
  const problems = [];
  const notes = [];

  if (!ev || typeof ev !== "object") {
    return { ok: false, problems: ["motion event must be an object"], notes };
  }

  if (typeof ev.objectId !== "string" || ev.objectId.length === 0) {
    problems.push("objectId is required");
  }

  const gesture = ACTIONS[ev.action] ?? ev.action;
  if (!MOTION_GESTURES[gesture]) {
    problems.push(
      `unknown action "${ev.action}"; accepted: ${Object.keys(ACTIONS).join(", ")}`,
    );
  }

  // A frame or a sample, never both, never neither.
  const hasFrame = Number.isFinite(ev.frame);
  const hasSample = Number.isInteger(ev.sample);
  if (!hasFrame && !hasSample) {
    problems.push("either frame or sample is required");
  } else if (hasFrame && hasSample) {
    notes.push("both frame and sample given; frame is used and sample ignored");
  }
  if (hasFrame && ev.frame < 0) problems.push("frame must not be negative");
  if (hasSample && ev.sample < 0) problems.push("sample must not be negative");

  if (ev.intent !== undefined && !INTENTS[ev.intent]) {
    problems.push(`unknown intent "${ev.intent}"; accepted: ${Object.keys(INTENTS).join(", ")}`);
  }

  for (const k of ["intensity", "speed"]) {
    if (ev[k] !== undefined && (typeof ev[k] !== "number" || ev[k] < 0 || ev[k] > 1)) {
      problems.push(`${k} must be a number between 0 and 1`);
    }
  }
  if (ev.position !== undefined) {
    const p = ev.position;
    if (typeof p !== "object" || p === null) {
      problems.push("position must be an object");
    } else {
      if (p.x !== undefined && (p.x < -1 || p.x > 1)) problems.push("position.x must be within -1..1");
      if (p.distance !== undefined && (p.distance < 0 || p.distance > 1)) {
        problems.push("position.distance must be within 0..1");
      }
    }
  }

  return { ok: problems.length === 0, problems, notes, gesture };
}

/**
 * Resolve a motion event into a sound decision.
 *
 * Returns `{ ok, sound?, silent?, reason?, ... }`. A silent intent is a SUCCESS with no
 * sound, not a failure — the caller must be able to distinguish "the engine declined"
 * from "the engine could not".
 */
export function resolveMotionEvent(ev, bank, { fps = DEFAULT_FPS, sampleRate = 48000 } = {}) {
  const v = validateMotionEvent(ev, { fps, sampleRate });
  if (!v.ok) {
    return { ok: false, objectId: ev?.objectId ?? null, problems: v.problems, notes: v.notes };
  }

  const atSample = Number.isFinite(ev.frame)
    ? frameToSample(ev.frame, fps, sampleRate)
    : ev.sample;

  const intent = ev.intent ?? "essential";
  if (intent === "silent") {
    return {
      ok: true,
      silent: true,
      objectId: ev.objectId,
      action: ev.action,
      atSample,
      reason: "intent is silent; no sound is placed",
      notes: v.notes,
    };
  }

  const density = ev.intensity ?? 0.5;
  const speed = ev.speed ?? 0.5;
  const sound = motionToSound(
    {
      gesture: v.gesture,
      material: ev.material ?? null,
      intensity: density,
      speed,
      atSample,
    },
    bank,
  );

  if (!sound.ok) {
    return {
      ok: false,
      objectId: ev.objectId,
      action: ev.action,
      atSample,
      problems: sound.problems,
      notes: [...v.notes, ...(sound.assumptions ?? [])],
    };
  }

  // Position shapes pan and distance; absent position means centred and near.
  const pan = ev.position?.x ?? 0;
  const distance = ev.position?.distance ?? 0.25;

  const intentGain = INTENTS[intent].gainDb ?? 0;

  return {
    ok: true,
    objectId: ev.objectId,
    action: ev.action,
    gesture: v.gesture,
    intent,
    atSample,
    atFrame: Number.isFinite(ev.frame) ? ev.frame : sampleToFrame(atSample, fps, sampleRate),
    soundId: sound.soundId,
    params: {
      gainDb: Number((sound.params.gainDb + intentGain).toFixed(2)),
      pitchSemitones: sound.params.pitchSemitones,
      playDurationSec: sound.params.playDurationSec,
    },
    position: { pan, distance },
    provenance: sound.provenance,
    notes: [...v.notes, ...(sound.assumptions ?? [])],
  };
}

/**
 * Resolve a whole sequence.
 *
 * Returns the placed sounds and two lists the caller needs: events it refused, and
 * events it silenced. They are separate because one is a mistake and the other is a
 * decision, and a report that merges them hides which is which.
 */
export function resolveSequence(events, bank, opts = {}) {
  const placed = [];
  const refused = [];
  const silenced = [];

  for (const ev of events) {
    const r = resolveMotionEvent(ev, bank, opts);
    if (!r.ok) {
      refused.push({ objectId: r.objectId, action: r.action, problems: r.problems });
    } else if (r.silent) {
      silenced.push({ objectId: r.objectId, action: r.action, atSample: r.atSample, reason: r.reason });
    } else {
      placed.push(r);
    }
  }

  placed.sort((a, b) => a.atSample - b.atSample);

  return {
    placed,
    refused,
    silenced,
    summary: {
      events: events.length,
      placed: placed.length,
      refused: refused.length,
      silenced: silenced.length,
      // Section 2 is explicit that adding effects must earn its place; this is the
      // number that shows whether it did.
      silenceRatio: Number((silenced.length / Math.max(1, events.length)).toFixed(3)),
    },
  };
}
