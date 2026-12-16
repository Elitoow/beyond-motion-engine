/**
 * Demo sequences for the PORT-03 integration.
 *
 * A note on provenance, stated plainly: the PORT-02 contract and the Meeting material are
 * not present on this machine, so these sequences are built on the audiovisual contract
 * this engine defines, not on PORT-02's real files. They exercise every part of the
 * interface — shots, cuts, contacts, authorised sounds, music continuity, missing
 * dependencies — but their alignment with PORT-02 is unverified until that contract
 * arrives.
 *
 * Both use only sounds that exist in the shipped bank. A demo that needed a sound the
 * bank does not have would be a demo of the error path, which is useful but is not what
 * was asked for.
 */

export const MEETING = {
  id: "meeting",
  title: "Meeting — four seconds",
  frames: 96,                       // 4.000 s
  expectedSamples: 192000,
  seed: 2024,
  shots: [
    { index: 0, startFrame: 0, endFrame: 32, label: "wide" },
    { index: 1, startFrame: 32, endFrame: 64, label: "two-shot" },
    { index: 2, startFrame: 64, endFrame: 96, label: "close" },
  ],
  music: { instrument: "inst_harp", intensity: 0.35, targetPeakDb: -22, seed: 2024 },
  events: [
    // Cuts. They are editorial: the engine sees them and deliberately makes no sound.
    { class: "editorial", kind: "cut", frame: 32, label: "cut to two-shot" },
    { class: "editorial", kind: "cut", frame: 64, label: "cut to close" },

    // Physical contacts the motion engine reports.
    { class: "contact", frame: 12, soundId: "step_wood", gainDb: -4,
      objectId: "chair", action: "object_hit", label: "chair settles" },
    { class: "contact", frame: 44, soundId: "step_wood", gainDb: -6,
      objectId: "foot", action: "foot_contact", label: "foot shifts" },
    { class: "contact", frame: 78, soundId: "metal_clang", gainDb: -10,
      objectId: "mug", action: "object_hit", label: "mug meets table" },

    // Sounds the direction asked for.
    { class: "authorized", frame: 20, soundId: "button_click", gainDb: -8,
      label: "phone unlocks" },
    { class: "authorized", frame: 88, soundId: "door_close", gainDb: -6,
      label: "door closes" },
  ],
};

export const TAMANHO_DO_PROBLEMA_C = {
  id: "tamanho-do-problema-c",
  title: "O Tamanho do Problema — versão cinematográfica C",
  frames: 576,                      // 24.000 s
  expectedSamples: 1152000,
  seed: 7314,
  shots: [
    { index: 0, startFrame: 0, endFrame: 96, label: "establishing" },
    { index: 1, startFrame: 96, endFrame: 160, label: "the object" },
    { index: 2, startFrame: 160, endFrame: 256, label: "the hand" },
    { index: 3, startFrame: 256, endFrame: 352, label: "the reaction" },
    { index: 4, startFrame: 352, endFrame: 480, label: "the wide" },
    { index: 5, startFrame: 480, endFrame: 576, label: "the cut to black" },
  ],
  // One music pass for twenty-four seconds. The five cuts above must not restart it.
  music: { instrument: "inst_harp", intensity: 0.45, targetPeakDb: -20, seed: 7314 },
  events: [
    // Editorial: every cut is declared, and none of them sounds.
    { class: "editorial", kind: "cut", frame: 96, label: "cut: the object" },
    { class: "editorial", kind: "cut", frame: 160, label: "cut: the hand" },
    { class: "editorial", kind: "cut", frame: 256, label: "cut: the reaction" },
    { class: "editorial", kind: "cut", frame: 352, label: "cut: the wide" },
    { class: "editorial", kind: "cut", frame: 480, label: "cut to black" },

    // Contacts spread across the cuts, on absolute samples.
    { class: "contact", frame: 18, soundId: "step_wood", gainDb: -8,
      objectId: "foot", action: "foot_contact", label: "first step" },
    { class: "contact", frame: 54, soundId: "step_wood", gainDb: -9,
      objectId: "foot", action: "foot_contact", label: "second step" },
    { class: "contact", frame: 132, soundId: "metal_clang", gainDb: -12,
      objectId: "object", action: "object_hit", label: "object set down" },
    { class: "contact", frame: 210, soundId: "step_wood", gainDb: -7,
      objectId: "foot", action: "foot_contact", label: "step past the cut" },
    { class: "contact", frame: 300, soundId: "metal_clang", gainDb: -9,
      objectId: "object", action: "object_hit", label: "impact" },
    { class: "contact", frame: 404, soundId: "step_wood", gainDb: -10,
      objectId: "foot", action: "foot_contact", label: "turning" },
    { class: "contact", frame: 512, soundId: "metal_clang", gainDb: -11,
      objectId: "object", action: "object_hit", label: "settling" },

    // Authorised cues.
    { class: "authorized", frame: 40, soundId: "button_click", gainDb: -12,
      label: "small mechanism" },
    { class: "authorized", frame: 260, soundId: "button_click", gainDb: -10,
      label: "decision" },
    { class: "authorized", frame: 544, soundId: "door_close", gainDb: -8,
      label: "door, after the last cut" },
  ],
};

export const EXAMPLES = { meeting: MEETING, tamanho: TAMANHO_DO_PROBLEMA_C };
