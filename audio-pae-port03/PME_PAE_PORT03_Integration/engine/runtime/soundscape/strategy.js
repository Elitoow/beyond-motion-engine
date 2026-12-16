/**
 * Acoustic strategy selection.
 *
 * The Festival 03 result and the ablation point the same way: the recording is the
 * environment, and everything added to it is a subtraction unless it is adding
 * something the recording genuinely lacks. So the engine needs to know, per source,
 * whether the recording already contains the phenomenon before it places anything.
 *
 * That is what this module decides. It is deliberately small and declarative:
 *
 *   RECORDING   the field recording alone carries the scene
 *   COMPOSED    two or more recordings combine, still no placed events
 *   HYBRID      the recording plus events that the recording does not contain
 *
 * The decision is driven by measured facts about each recording — how much attack
 * structure it already has — recorded in the manifest as `attackDensityPerMin`.
 * Nothing here guesses; a source with no measurement is treated as already complete,
 * because adding to it is the riskier mistake.
 */

/**
 * How much punctual structure a recording already contains, per minute.
 *
 * Measured by countAttacks(): blocks rising more than 8 dB above a half-second
 * running median. A rain recording scores 50-65; an empty room scores 0.
 */
export function isAlreadyPunctuated(meta, thresholdPerMin = 8) {
  if (!meta) return true;
  const d = meta.attackDensityPerMin;
  if (typeof d !== "number") return true; // unknown: assume complete
  return d >= thresholdPerMin;
}

/**
 * Phenomena each environment's recordings genuinely lack.
 *
 * This is a judgement per environment rather than a rule, and it is written down so
 * it can be argued with. The test for inclusion is narrow: the recording must not
 * contain the phenomenon AND the phenomenon must belong to the place.
 *
 * What is NOT here matters as much. `house_storm` has no entries because a rain
 * recording already contains rain striking surfaces; adding gutters and window taps
 * was the duplication that made D lose to C. `forest_dawn` has none because the
 * forest recording was made on location and already has its birds.
 */
export const MISSING_PHENOMENA = {
  // An empty workshop: no water, no clock, no structure moving. A drip and a creak
  // are additions the recording does not contain.
  quiet_workshop: ["drip", "structure_creak"],

  // The forest has its own birds; what it lacks is anything indicating a person.
  // Nothing is added, because nothing in this scene is human.
  forest_dawn: [],

  // Rain contains rain. Nothing to add.
  house_storm: [],

  // The street recording has traffic; a gate is a different object entirely and its
  // sound is not in the recording.
  residential_night: ["gate"],

  // Driving contains the road; wipers are a separate mechanism the recording lacks.
  car_moving: ["wipers"],

  // Industrial sites have machinery; a metal impact is a distinct event.
  industrial_distant: ["metal_impact"],
};

/**
 * Choose a strategy for one environment.
 *
 * Two different questions are answered here, and conflating them is what made the
 * first version return "no events" for all six environments:
 *
 *   WHICH STRATEGY  is the honest default? If the recordings carry the scene, the
 *                   answer is RECORDING or COMPOSED and nothing should be added.
 *
 *   WHAT IS JUSTIFIED  is not "nothing" — it is the specific events that add a
 *                   phenomenon the recordings do not contain. A workshop recording
 *                   has no dripping water, so a drip is an addition, not a
 *                   duplication. A rain recording already has rain hitting things,
 *                   so a gutter drip is a duplication.
 *
 * The first version skipped the second question and suppressed every event, which
 * would have made a festival whose two middle arms were identical. So the decision
 * now reports both: the strategy, and the events that would be legitimate if events
 * are wanted at all.
 */
export function chooseStrategy(env, environmentId, fieldBank, bindings, eventBindings = null) {
  const map = bindings[environmentId] ?? {};
  // Event sources live in a different map from bed sources. Passing only the bed map
  // here made every event look unbound, which silently suppressed all of them and
  // left the festival with two identical middle arms.
  const evMap = (eventBindings ?? bindings)[environmentId] ?? {};
  const lookup = (id) => map[id] ?? evMap[id] ?? null;
  const bedSources = env.sources.filter((s) => s.kind === "bed");
  const eventSources = env.sources.filter((s) => s.kind !== "bed");

  const beds = bedSources.map((s) => {
    const b = map[s.id];
    const ids = b?.field ? (Array.isArray(b.field) ? b.field : [b.field]) : [];
    const metas = ids.map((id) => fieldBank.meta(id)).filter(Boolean);
    return { source: s.id, ids, metas };
  });

  const totalBeds = beds.reduce((n, b) => n + b.ids.length, 0);
  const richest = beds
    .flatMap((b) => b.metas.map((m) => ({ bed: b.source, meta: m })))
    .sort((x, y) => (y.meta.attackDensityPerMin ?? 0) - (x.meta.attackDensityPerMin ?? 0))[0];

  const bedsAreRich = richest && isAlreadyPunctuated(richest.meta);

  // Which events would add something the bed does not already have? The answer is
  // the declared list for this environment, not a threshold test: whether a rain
  // recording has "enough" attacks is not the question, the question is whether the
  // phenomenon is a different phenomenon.
  const allowed = new Set(MISSING_PHENOMENA[environmentId] ?? []);
  const justified = [];
  const duplicates = [];
  for (const ev of eventSources) {
    const b = lookup(ev.id);
    if (!b || b.unbound || b.suppressed) continue;
    if (allowed.has(ev.id)) {
      justified.push(ev.id);
    } else {
      duplicates.push({
        source: ev.id,
        reason: bedsAreRich
          ? `the bed already contains this phenomenon ` +
            `(${richest.bed}: ${richest.meta.attackDensityPerMin}/min, ${richest.meta.punctualStructure})`
          : "not a phenomenon this place lacks",
      });
    }
  }

  let strategy;
  let reason;
  if (totalBeds === 0) {
    strategy = "EMPTY";
    reason = "no recording bound";
  } else if (justified.length === 0) {
    strategy = totalBeds === 1 ? "RECORDING" : "COMPOSED";
    reason = totalBeds === 1
      ? "one field recording carries the scene; nothing to add"
      : `${totalBeds} recordings composed; the material already contains the events`;
  } else {
    strategy = "HYBRID";
    reason = `recording plus ${justified.length} events it does not contain`;
  }

  return { strategy, reason, justified, duplicates, beds, bedsAreRich: !!bedsAreRich };
}
