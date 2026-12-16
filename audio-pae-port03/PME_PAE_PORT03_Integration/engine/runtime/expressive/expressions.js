/**
 * ExpressionBank 01 — non-verbal storytelling sound.
 *
 * Section 5 asks for expression: discovery, surprise, joy, curiosity, suspense,
 * revelation, magic, failure, victory. It also warns, in the same breath, against
 * the effects AI-generated video overuses. That warning is the design constraint, and
 * it is why this module works the way it does.
 *
 * WHAT IS NOT USED, AND WHY
 *
 * The bank contains whoosh, riser, reverse_whoosh, boom_low, cinematic_hit, shimmer
 * and faller. Every one of them is the vocabulary of a trailer. They are effective
 * at a size this project is not aiming for, and they are the most recognisable
 * signature of generated video. None of them appears in any expression below.
 *
 * WHAT IS USED INSTEAD
 *
 * Small tonal objects, single instrument notes, and the pitch and dynamics of those
 * two. An expression is built from three things:
 *
 *   SOURCE     one recorded object or one instrument note
 *   PITCH      a transposition, measured against the source's own detected f0
 *   ENVELOPE   an attack and a decay shaped to the feeling
 *
 * A single harp note, raised a fifth and shortened, is a discovery. The same note
 * lowered and lengthened is a small failure. Neither needs a riser, and both keep a
 * pitch, which means they can also agree with the music instead of fighting it.
 *
 * Every expression therefore carries a `pitchClass` when it is tonal, so the music
 * layer can place it in key. An expression that clashes with the score is worse than
 * no expression.
 */

/**
 * The nine expressions, each defined by intent rather than by a sound effect name.
 *
 * `sources` lists bank ids in preference order; the renderer picks the first that
 * exists. `semitones` is an interval, not an absolute pitch, because the expression
 * must be transposable into whatever key the music is in.
 */
export const EXPRESSIONS = {
  discovery: {
    intent: "something was found; quiet attention, then yes",
    sources: ["inst_harp", "toy_bell_1"],
    semitones: [0, 7],
    intervalSec: 0.11,
    attackSec: 0.004,
    decaySec: 1.1,
    contour: "rise",
    gainDb: -16,
    note: "two notes upward, the second higher — the smallest possible 'ah'",
  },

  surprise: {
    intent: "unexpected; a startle held short of alarm",
    sources: ["metal_clang", "toy_bell_1"],
    semitones: [0],
    intervalSec: 0,
    attackSec: 0.002,
    decaySec: 0.32,
    contour: "flat",
    gainDb: -13,
    note: "one short bright strike; short decay is what makes it surprise and not alarm",
  },

  joy: {
    intent: "delight; the body moves before the mind decides",
    sources: ["inst_flute", "inst_harp"],
    semitones: [0, 4, 7, 12],
    intervalSec: 0.13,
    attackSec: 0.012,
    decaySec: 0.55,
    contour: "rise",
    gainDb: -15,
    note: "a major arpeggio, short — joy is faster than discovery",
  },

  curiosity: {
    intent: "leaning in; a question without words",
    sources: ["bubble", "plastic_tap_1"],
    semitones: [0, 2],
    intervalSec: 0.19,
    attackSec: 0.006,
    decaySec: 0.45,
    contour: "rise",
    gainDb: -20,
    note: "a small rounded pop, then a slightly higher one; tiny and rounded, never sharp",
  },

  suspense: {
    intent: "something is about to happen; held breath",
    sources: ["inst_cello", "inst_piano"],
    semitones: [0],
    intervalSec: 0,
    attackSec: 0.35,
    decaySec: 2.4,
    contour: "flat",
    gainDb: -22,
    note: "a low sustained tone with a slow attack — no tremolo, no sting",
  },

  revelation: {
    intent: "the thing understood at once; a door opening in the listener",
    sources: ["toy_bell_1", "inst_harp"],
    semitones: [0, 5, 12],
    intervalSec: 0.16,
    attackSec: 0.005,
    decaySec: 2.0,
    contour: "rise",
    gainDb: -14,
    note: "a fourth then an octave; a fourth is opening, not triumphant",
  },

  magic: {
    intent: "impossible but gentle; a shimmer that is a real object",
    sources: ["water_drop", "toy_bell_1"],
    semitones: [0, 7, 12, 19],
    intervalSec: 0.07,
    attackSec: 0.003,
    decaySec: 1.6,
    contour: "rise",
    gainDb: -18,
    note: "stacked fifths, fast and quiet — built from a drip, not from a shimmer patch",
  },

  failure: {
    intent: "it did not work; small, not humiliating",
    sources: ["toy_plop_1", "inst_piano"],
    semitones: [0, -2],
    intervalSec: 0.15,
    attackSec: 0.008,
    decaySec: 0.5,
    contour: "fall",
    gainDb: -17,
    note: "two notes downward by a second; a minor third would be too sad",
  },

  victory: {
    intent: "it worked; pleased rather than bombastic",
    sources: ["inst_harp", "inst_percussion"],
    semitones: [0, 4, 7, 12, 16],
    intervalSec: 0.10,
    attackSec: 0.006,
    decaySec: 0.9,
    contour: "rise",
    gainDb: -14,
    note: "an arpeggio up to the major third above the octave; short, no cymbal",
  },
};

/**
 * Effects that exist in the bank and must never be selected by default.
 *
 * They are named here so the exclusion is explicit and testable rather than a
 * matter of remembering.
 */
export const BANNED_EXPRESSIONS = {
  whoosh: "trailer vocabulary; the most recognisable AI-video signature",
  riser: "trailer vocabulary; creates tension mechanically",
  reverse_whoosh: "trailer vocabulary",
  boom_low: "trailer vocabulary; used as emphasis when emphasis should come from the cut",
  cinematic_hit: "trailer vocabulary; too large for these stories",
  shimmer: "the generic 'magic' patch; magic here is built from a real object",
  faller: "trailer vocabulary",
};

/** All expression ids, in a stable order. */
export const EXPRESSION_IDS = Object.keys(EXPRESSIONS);

/**
 * How much an expression is shaped for a given audio style.
 *
 * Section 3 asks whether one event can have different acoustic representations, and
 * warns against applying comic exaggeration indiscriminately. So exaggeration is a
 * number on a style, and it changes specific parameters — never everything at once.
 *
 * At 0 the expression is as close to natural as the source allows. At 1 it is
 * clearly stylised. Between, it grows smoothly. No style adds effects the base
 * expression does not have; it only scales what is there.
 */
export function shapeForStyle(expr, exaggeration = 0.25) {
  const x = Math.max(0, Math.min(1, exaggeration));
  return {
    // Stylisation shortens the attack and tightens the decay: a cartoon is snappier.
    attackSec: expr.attackSec * (1 - 0.55 * x),
    decaySec: expr.decaySec * (1 - 0.35 * x),
    // Intervals widen so the contour reads more clearly at a glance.
    intervals: expr.semitones.map((s, i) => (i === 0 ? s : s * (1 + 0.45 * x))),
    // Level rises slightly, because a stylised gesture is more present.
    gainDb: expr.gainDb + 2.5 * x,
    // Pitch spread between repeats of the same gesture.
    detuneCents: 14 * x,
  };
}
