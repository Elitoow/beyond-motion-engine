/**
 * Acoustic Motion — a movement names a sound, a sound follows the movement.
 *
 * Section 7 asks for a declarative association between actions and sound, where the
 * sound follows the intensity, speed, material and context of the action. It also
 * states three constraints that shape the whole design:
 *
 *   "Não gerar sons em função de mudanças internas de representação gráfica."
 *   "Não inferir colisões físicas sem informações suficientes."
 *   "Preservar o sincronismo exato por amostras."
 *
 * So this module never inspects geometry and never guesses. A movement arrives as an
 * explicit declaration — what happened, to what, how hard, at which sample — and the
 * sound is derived from that declaration alone. If a value is missing, the result is a
 * stated assumption or a refusal, never an inference from pixels.
 *
 * The three numbers that make a movement a sound are:
 *
 *   intensity  0..1   how hard, how far, how much
 *   speed      0..1   how fast the gesture is; shortens and brightens
 *   material   a name the foley bank already knows: wood, metal, plastic, stone…
 *
 * Everything else is derived from those, which means a small model can author a
 * movement with three numbers and a word.
 */

/** What each gesture does to a chosen foley sound. */
export const MOTION_GESTURES = {
  footstep: {
    intent: "a foot meets a surface",
    categories: ["footstep"],
    materialMatters: true,
    // A footstep's weight is the low end; its surface is the transient.
    pitchFromSpeed: 0.06,
    gainFromIntensity: 9,
    lengthScale: [1.0, 0.82],
    note: "one sound per step; the surface comes from `material`",
  },

  landing: {
    intent: "a body arrives on a surface after being airborne",
    categories: ["landing", "impact"],
    materialMatters: true,
    // A landing is a body event; the surface colours it rather than defining it.
    neutralFallback: true,
    pitchFromSpeed: 0.10,
    gainFromIntensity: 13,
    lengthScale: [1.15, 0.9],
    note: "heavier than a step and allowed to be louder; a landing is an event",
  },

  collision: {
    intent: "an object meets another object",
    categories: ["impact", "metal", "wood", "plastic"],
    materialMatters: true,
    pitchFromSpeed: 0.14,
    gainFromIntensity: 12,
    lengthScale: [1.0, 0.75],
    note: "material decides which bank entry; speed decides how sharp",
  },

  rotation_start: {
    intent: "a wheel or mechanism begins to turn",
    categories: ["mechanism", "tool"],
    pitchFromSpeed: 0.22,
    gainFromIntensity: 7,
    lengthScale: [1.3, 1.0],
    note: "a start is a short mechanism sound, not a continuous loop",
  },

  door: {
    intent: "a door or lid opens or closes",
    categories: ["door"],
    pitchFromSpeed: 0.08,
    gainFromIntensity: 8,
    lengthScale: [1.0, 0.95],
    note: "opening and closing are separate bank entries; the caller states which",
  },

  decelerate: {
    intent: "something that was moving slows down and stops",
    categories: ["mechanism", "tool"],
    // Braking is the opposite of starting in both senses that matter: it lasts rather
    // than begins, and it settles downward rather than rising. ART-A01.3 used
    // rotation_start for this because nothing else was available, which made a vehicle
    // braking sound like a mechanism starting — the same gesture, opposite meaning.
    pitchFromSpeed: -0.10,
    gainFromIntensity: 11,
    lengthScale: [2.2, 1.1],
    note: "a sustained gesture; duration shrinks as braking gets harder, because a hard " +
          "brake is short and a gentle one is long",
  },

  discovery: {
    intent: "an object is revealed, found, or uncovered",
    categories: ["cloth", "plastic"],
    materialMatters: true,
    pitchFromSpeed: 0.05,
    gainFromIntensity: 6,
    lengthScale: [1.0, 0.9],
    note: "the small physical sound of finding; the expression layer adds the feeling",
  },

  object_move: {
    intent: "an object is dragged, lifted or placed",
    categories: ["cloth", "plastic", "mechanism"],
    materialMatters: true,
    pitchFromSpeed: 0.09,
    gainFromIntensity: 8,
    lengthScale: [1.1, 0.9],
    note: "used for hands on things",
  },
};

export const MOTION_GESTURE_IDS = Object.keys(MOTION_GESTURES);

/**
 * Turn a declared movement into sound parameters.
 *
 * Deliberately total: every input has a documented default, and the result says which
 * fields were assumed. A renderer that silently guessed would violate the section's
 * third constraint, so the assumptions travel with the answer.
 */
export function motionToSound(motion, bank) {
  const gesture = MOTION_GESTURES[motion?.gesture];
  if (!gesture) {
    return {
      ok: false,
      problems: [
        `unknown gesture "${motion?.gesture}"; available: ${MOTION_GESTURE_IDS.join(", ")}`,
      ],
    };
  }

  const assumptions = [];
  let intensity = motion.intensity;
  if (typeof intensity !== "number") {
    intensity = 0.5;
    assumptions.push("intensity assumed 0.5");
  }
  intensity = clamp01(intensity);

  let speed = motion.speed;
  if (typeof speed !== "number") {
    speed = 0.5;
    assumptions.push("speed assumed 0.5");
  }
  speed = clamp01(speed);

  const material = motion.material ?? null;

  // Whether material narrows the choice is a property of the gesture, declared on the
  // gesture itself rather than inferred from its category list. My first attempt
  // derived it from the categories, which was wrong in both directions: it made
  // "door" material-specific (a hinge is not wooden) and made "discovery"
  // material-neutral (cloth and plastic are exactly the materials it distinguishes).
  const materialMatters = gesture.materialMatters === true;

  if (materialMatters && !material) {
    assumptions.push("no material stated; the first entry in the category will be used");
  } else if (!materialMatters && material) {
    assumptions.push(`material "${material}" ignored: this gesture is not material-specific`);
  }

  const chosen = pickFoley(gesture, materialMatters ? material : null, bank);
  if (chosen?.substituted) {
    // Say it plainly: the surface was not available, so a body-impact sound stands in.
    assumptions.push(
      `no "${chosen.forMaterial}" entry for this gesture; used the material-neutral "${chosen.id}"`,
    );
  }
  if (!chosen) {
    return {
      ok: false,
      problems: [
        `no foley entry for gesture "${motion.gesture}"` +
        (material && materialMatters ? ` on material "${material}"` : ""),
      ],
      assumptions,
    };
  }

  // Intensity is loudness and also length: a harder landing is longer, a harder
  // collision is shorter and brighter. The sign comes from the gesture, because the
  // physics of a footstep and a collision are not the same.
  const gainDb = gesture.gainFromIntensity * (intensity - 0.5) * 2;
  const lengthScale = gesture.lengthScale[0]
    + (gesture.lengthScale[1] - gesture.lengthScale[0]) * speed;

  // Speed brightens by shortening, not by filtering: filtering a real recording to
  // make it "faster" is the artefact that makes processed foley sound processed.
  const pitchSemitones = gesture.pitchFromSpeed * (speed - 0.5) * 2 * 12;

  return {
    ok: true,
    gesture: motion.gesture,
    intent: gesture.intent,
    soundId: chosen.id,
    category: chosen.category,
    // Sample-exact placement: the caller states the frame, this never rounds it away.
    atSample: Number.isInteger(motion.atSample) ? motion.atSample : null,
    params: {
      gainDb: Number(gainDb.toFixed(2)),
      pitchSemitones: Number(pitchSemitones.toFixed(2)),
      lengthScale: Number(lengthScale.toFixed(3)),
      playDurationSec: Number((chosen.duration * lengthScale).toFixed(4)),
    },
    assumptions,
    provenance: {
      authored: chosen.authored,
      license: chosen.license,
      source: chosen.source,
    },
  };
}

/**
 * Entries that represent the BODY rather than a material.
 *
 * Only used by gestures where the material is secondary. A body arriving on a surface
 * sounds like a body arriving; the surface colours it, it does not define it. So a
 * landing on grass can use a thud and say that it did.
 *
 * A COLLISION is the opposite: wood against metal and wood against plastic are
 * different events, and a generic thud would be the silent substitution this project
 * keeps finding. So `neutralFallback: true` is set per gesture, not globally, and the
 * first version — which applied it to everything — was wrong in exactly that way. The
 * test that caught it asserted an impossible material must be refused, and it was
 * accepted.
 */
const NEUTRAL_IDS = new Set(["thud", "impact_soft", "impact_hard"]);

function pickFoley(gesture, material, bank) {
  const entries = bank?.entries ?? bank ?? [];
  const inCategory = entries.filter((e) => gesture.categories.includes(e.category));
  if (inCategory.length === 0) return null;

  if (material) {
    const byMaterial = inCategory.filter(
      (e) => Array.isArray(e.materials) && e.materials.includes(material),
    );
    if (byMaterial.length > 0) return { ...summarise(byMaterial[0]), substituted: false };

    if (gesture.neutralFallback) {
      const neutral = inCategory.find((e) => NEUTRAL_IDS.has(e.id));
      if (neutral) return { ...summarise(neutral), substituted: true, forMaterial: material };
    }
    // No entry and no neutral fallback for this gesture: refuse.
    return null;
  }
  return { ...summarise(inCategory[0]), substituted: false };
}

function summarise(entry) {
  const v = entry.variants?.[0] ?? {};
  return {
    id: entry.id,
    category: entry.category,
    duration: v.duration ?? 0.3,
    authored: entry.authored,
    license: entry.license,
    source: entry.source,
  };
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

/**
 * Validate a motion block. Separate from motionToSound so a project can be checked
 * before anything is rendered.
 */
export function validateMotion(motion) {
  const problems = [];
  if (!motion || typeof motion !== "object") {
    return { ok: false, problems: ["motion must be an object"] };
  }
  if (!MOTION_GESTURES[motion.gesture]) {
    problems.push(`unknown gesture "${motion.gesture}"`);
  }
  if (!Number.isInteger(motion.atSample)) {
    problems.push("atSample must be an integer sample index");
  } else if (motion.atSample < 0) {
    problems.push("atSample must not be negative");
  }
  for (const k of ["intensity", "speed"]) {
    if (motion[k] !== undefined) {
      if (typeof motion[k] !== "number" || motion[k] < 0 || motion[k] > 1) {
        problems.push(`${k} must be a number between 0 and 1`);
      }
    }
  }
  return { ok: problems.length === 0, problems };
}
