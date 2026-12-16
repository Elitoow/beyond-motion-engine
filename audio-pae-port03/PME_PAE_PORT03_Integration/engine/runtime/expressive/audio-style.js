/**
 * Audio Style DNA — four profiles, one shared infrastructure.
 *
 * Section 6 asks for a compact declarative description of a production's sonic
 * identity, and is explicit that it must not be presented as implemented before it
 * runs. So this file defines the profiles and the validation; whether they produce
 * four different-sounding results is a question for the Style Audio Lab, not for
 * this file's comments.
 *
 * The four profiles are not four engines. They are four sets of numbers over the
 * same foley bank, the same expression bank, the same ambience and the same composer.
 * What changes is how those are selected, shaped and balanced — which is the only way
 * four styles can share an infrastructure without becoming four codebases.
 *
 * `exaggeration` is the one parameter that touches everything, and it is deliberately
 * a single axis: stylisation in this engine means sharper attacks, wider intervals,
 * more present foley, and less ambience. A profile that wanted sharper attacks but
 * natural ambience cannot express that, and that limitation is honest — a second axis
 * without evidence for it would be invention.
 */

export const AUDIO_STYLES = {
  natural_cinema: {
    family: "natural_cinema",
    title: "Natural Cinema",
    description:
      "Real recordings kept as they are. Foley present but unshaped, expression almost absent, " +
      "ambience carrying the space. The style that has to survive being compared to reality.",
    foley: "natural",
    expression: "restrained",
    music: "sparse",
    ambience: "natural",
    exaggeration: 0.0,
    params: {
      // Foley is the recording itself: no pitch shift, no re-envelope.
      foleyGainDb: -8,
      foleyPitchJitterCents: 0,
      foleyUseAlternates: false,
      expressionGainDb: -26,
      expressionRate: 0.35,
      ambienceGainDb: 0,
      musicGainDb: -4,
      // Silence is allowed to be longer; nothing fills gaps.
      minEventGapSec: 0.45,
    },
  },

  storybook: {
    family: "storybook",
    title: "Storybook",
    description:
      "A gentle illustrated world. Foley softened and slightly pitched up, expression made of " +
      "single instrument notes, ambience reduced so the page can be heard. Warm, unhurried.",
    foley: "soft",
    expression: "gentle",
    music: "playful",
    ambience: "reduced",
    exaggeration: 0.25,
    params: {
      foleyGainDb: -6,
      foleyPitchJitterCents: 18,
      foleyUseAlternates: true,
      expressionGainDb: -19,
      expressionRate: 0.75,
      ambienceGainDb: -6,
      musicGainDb: -3,
      minEventGapSec: 0.3,
    },
  },

  cartoon: {
    family: "cartoon",
    title: "Cartoon",
    description:
      "Physical comedy. Foley pitched and shortened, expression louder and wider, ambience " +
      "pushed back. Exaggeration is real here, but still bounded — a cartoon, not a parody.",
    foley: "punchy",
    expression: "bold",
    music: "lively",
    ambience: "thin",
    exaggeration: 0.75,
    params: {
      foleyGainDb: -3,
      foleyPitchJitterCents: 45,
      foleyUseAlternates: true,
      expressionGainDb: -12,
      expressionRate: 1.0,
      ambienceGainDb: -11,
      musicGainDb: -4,
      minEventGapSec: 0.22,
    },
  },

  toy_world: {
    family: "toy_world",
    title: "Toy World",
    description:
      "Everything is small and made of wood, plastic and tin. Foley pitched up and narrowed, " +
      "expression built from the toy bank, ambience almost absent. Frequently cute, never shrill.",
    foley: "tiny",
    expression: "toylike",
    music: "music_box",
    ambience: "minimal",
    exaggeration: 0.55,
    params: {
      foleyGainDb: -5,
      // Pitched up, but capped: past about +300 cents a footstep stops reading as a
      // footstep and starts reading as a fault.
      foleyPitchJitterCents: 120,
      foleyPitchShiftCents: 220,
      foleyUseAlternates: true,
      expressionGainDb: -15,
      expressionRate: 0.9,
      ambienceGainDb: -15,
      musicGainDb: -5,
      minEventGapSec: 0.26,
    },
  },

  // ---------------------------------------------------- ART-A01.1 additions --
  // Two visual styles the Delta is working in. They are added here rather than in a
  // second place because a style that lives outside the shared infrastructure stops
  // being a style and becomes a fork.

  traffic_sign: {
    family: "traffic_sign",
    title: "Traffic Sign",
    description:
      "Flat, graphic, high-contrast shapes. Sound is clean and close — short transients with " +
      "no room around them, like a sign being struck rather than a street being lived in. " +
      "Almost no ambience, because a flat composition has no depth to fill.",
    foley: "punchy",
    expression: "bold",
    music: "lively",
    ambience: "thin",
    exaggeration: 0.62,
    params: {
      foleyGainDb: -2,
      // Slightly sharpened rather than pitched: a sign is metal, and metal reads as
      // bright rather than high.
      foleyPitchJitterCents: 22,
      foleyPitchShiftCents: 45,
      foleyUseAlternates: true,
      expressionGainDb: -11,
      expressionRate: 1.0,
      ambienceGainDb: -18,
      musicGainDb: -6,
      // Tight pacing matches the visual rhythm of flat graphic animation.
      minEventGapSec: 0.18,
    },
  },

  block_world: {
    family: "block_world",
    title: "Block World",
    description:
      "Everything is a solid block: wooden, heavy, deliberate. Foley is low and short, with " +
      "the weight in the body rather than the transient. Music is sparse and structural.",
    foley: "natural",
    expression: "gentle",
    music: "sparse",
    ambience: "reduced",
    exaggeration: 0.35,
    params: {
      foleyGainDb: -3,
      // Pitched DOWN, which is the opposite of the toy profile: a block is heavier
      // than the object it represents, not lighter.
      foleyPitchJitterCents: 30,
      foleyPitchShiftCents: -140,
      foleyUseAlternates: true,
      expressionGainDb: -17,
      expressionRate: 0.7,
      ambienceGainDb: -9,
      musicGainDb: -6,
      // Blocks move at a readable, deliberate pace.
      minEventGapSec: 0.4,
    },
  },
};

export const AUDIO_STYLE_IDS = Object.keys(AUDIO_STYLES);

const ALLOWED = {
  foley: ["natural", "soft", "punchy", "tiny"],
  expression: ["restrained", "gentle", "bold", "toylike"],
  music: ["sparse", "playful", "lively", "music_box"],
  ambience: ["natural", "reduced", "thin", "minimal"],
};

/**
 * Validate a style block from a project file.
 *
 * Returns problems rather than throwing, so a caller can report every issue at once
 * instead of one per attempt. An unknown family is an error; an unknown adjective is
 * an error too, because silently accepting any string would make the DNA decorative.
 */
export function validateAudioStyle(style) {
  const problems = [];
  if (!style || typeof style !== "object") {
    return { ok: false, problems: ["audioStyle must be an object"] };
  }
  if (!style.family) {
    problems.push("audioStyle.family is required");
  } else if (!AUDIO_STYLES[style.family]) {
    problems.push(
      `unknown audioStyle.family "${style.family}"; available: ${AUDIO_STYLE_IDS.join(", ")}`,
    );
  }
  for (const [key, allowed] of Object.entries(ALLOWED)) {
    if (style[key] === undefined) continue;
    if (!allowed.includes(style[key])) {
      problems.push(`audioStyle.${key} "${style[key]}" is not one of ${allowed.join(", ")}`);
    }
  }
  if (style.exaggeration !== undefined) {
    if (typeof style.exaggeration !== "number" || style.exaggeration < 0 || style.exaggeration > 1) {
      problems.push("audioStyle.exaggeration must be a number between 0 and 1");
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Resolve a style block (family plus overrides) into concrete parameters. */
export function resolveStyle(style = {}) {
  const base = AUDIO_STYLES[style.family] ?? AUDIO_STYLES.natural_cinema;
  const exaggeration = typeof style.exaggeration === "number"
    ? style.exaggeration
    : base.exaggeration;

  // Overrides are applied to the family's parameters, not to its description. A
  // project may ask for a softer storybook without inventing a fifth family.
  const params = { ...base.params };
  const scaled = Math.max(0, Math.min(1, exaggeration));

  // Exaggeration moves foley gain and ambience depth along the same axis as the
  // profiles themselves, so a project can sit between two families if it wants to.
  params.foleyGainDb = base.params.foleyGainDb + 3.0 * (scaled - base.exaggeration);
  params.expressionGainDb = base.params.expressionGainDb + 3.0 * (scaled - base.exaggeration);
  params.ambienceGainDb = base.params.ambienceGainDb - 5.0 * (scaled - base.exaggeration);

  return {
    family: base.family,
    title: base.title,
    adjectives: {
      foley: style.foley ?? base.foley,
      expression: style.expression ?? base.expression,
      music: style.music ?? base.music,
      ambience: style.ambience ?? base.ambience,
    },
    exaggeration: Number(scaled.toFixed(3)),
    params,
  };
}
