#!/usr/bin/env node
/**
 * PORT-02 adapter: the real editorial timeline -> PAE.
 *
 * The delivered contract says, in its own words:
 *
 *   "This is an editorial contract, not contact forces or sound generation.
 *    No physical foley inference."
 *
 * and every event's `source` repeats it: "authorial action boundary",
 * "editorial timeline; not a sound cue",
 * "first sampled frame at or after operator phase knot; not physical impact".
 *
 * So this adapter deliberately produces NO foley. Mapping an action boundary to a
 * footstep would be inventing a physical contact that the motion engine did not report,
 * which the mission forbids and which PORT-02 explicitly rules out. Music carries the
 * sequence; anything else requires an explicit authorial cue, which these projects do
 * not contain.
 *
 * The three outputs the contract names are kept apart:
 *
 *   actionStarts   authorial action boundaries   -> editorial
 *   editorial      authored narrative cues       -> editorial
 *   cameraEvents   camera mode changes           -> editorial, never a sound
 */

/**
 * @param {object} audioTimeline  fixtures/*-events.json as delivered
 * @param {object} opts           { endorse: [{frame, soundId, gainDb, label}] }
 */
export function adaptPort02(audioTimeline, { endorse = [] } = {}) {
  const { fps, sampleRate, samplesPerFrame, frames, samplesPerChannel } = audioTimeline;

  if (fps !== 24) throw new Error(`PORT-02 declares ${fps} fps; the engine requires 24`);
  if (sampleRate !== 48000) throw new Error(`PORT-02 declares ${sampleRate} Hz; expected 48000`);
  if (samplesPerFrame !== 2000) throw new Error(`PORT-02 samplesPerFrame is ${samplesPerFrame}`);
  if (samplesPerChannel !== frames * samplesPerFrame) {
    throw new Error(
      `PORT-02 samplesPerChannel ${samplesPerChannel} != frames*samplesPerFrame ` +
      `${frames * samplesPerFrame}`);
  }

  const editorial = [];
  const push = (kind, e, reason) => editorial.push({
    class: "editorial",
    kind,
    frame: e.frame,
    atSample: e.frame * samplesPerFrame,
    actor: e.actor ?? null,
    action: e.action ?? null,
    target: e.target ?? null,
    source: e.source ?? null,
    reason,
  });

  for (const e of audioTimeline.actionStarts ?? []) {
    push("action_start", e, "authorial action boundary; not a contact");
  }
  for (const e of audioTimeline.editorial ?? []) {
    push(e.event ?? "editorial", e, "authored narrative cue");
  }
  for (const e of audioTimeline.cameraEvents ?? []) {
    push("camera", e, "camera mode change; PORT-02 states it is not a sound event");
  }

  // The adapter refuses to fabricate contacts. This is an assertion, not a comment.
  const fabricated = editorial.filter((e) => e.class === "contact");
  if (fabricated.length) throw new Error("adapter fabricated contact events");

  // Only an explicit endorsement from the author may add sound.
  const sounding = endorse.map((e) => ({
    class: "authorized",
    frame: e.frame,
    atSample: e.frame * samplesPerFrame,
    soundId: e.soundId,
    gainDb: e.gainDb ?? 0,
    label: e.label ?? null,
  }));

  for (const e of sounding) {
    if (!Number.isInteger(e.frame) || e.frame < 0 || e.frame >= frames) {
      throw new Error(`endorsed cue at frame ${e.frame} is outside 0..${frames - 1}`);
    }
  }

  return {
    frames,
    fps,
    sampleRate,
    samplesPerFrame,
    samplesPerChannel,
    events: [...editorial, ...sounding],
    report: {
      editorialCount: editorial.length,
      soundingCount: sounding.length,
      contactsProvidedByMotor: 0,
      contactsFabricated: 0,
      note: "PORT-02 supplies no physical contacts; none were invented.",
    },
  };
}
