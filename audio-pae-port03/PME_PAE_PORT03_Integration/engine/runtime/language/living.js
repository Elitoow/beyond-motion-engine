/**
 * User-defined environments in the declarative language.
 *
 * The brief requires environments to be expressible by the agent, not only as
 * six built-ins. This adds a `living` block to the project schema: sources,
 * positions, behaviours and relations, all as data.
 *
 * Safety posture is the same as the rest of the language: ids only, bounded
 * numbers, bounded counts. A project cannot name a generator or an asset that the
 * runtime does not already ship, and it cannot reach the filesystem.
 */

import { clamp } from "../dsp/buffer.js";
import { BED_MATERIALS } from "../synth/bed-materials.js";
import { PROCEDURAL_SOURCES } from "../synth/procedural-sources.js";

export const LIVING_LIMITS = Object.freeze({
  maxSources: 24,
  maxRelations: 4,
  minInterval: 0.05,
  maxInterval: 900,
});

const KINDS = new Set(["bed", "interval", "burst"]);

export class LivingSpecError extends Error {
  constructor(errors) {
    super("Invalid living environment:\n" + errors.map((e) => `  ${e.path}: ${e.message}`).join("\n"));
    this.errors = errors;
  }
}

/**
 * Validate a `living` block.
 *
 * @param {unknown} living
 * @param {object} opts
 * @param {Set<string>} opts.soundIds  ids the soundbank actually has
 * @returns {{ok:boolean, errors:{path:string,message:string}[]}}
 */
export function validateLiving(living, { soundIds }) {
  const errors = [];
  const err = (path, message) => errors.push({ path, message });

  if (!living || typeof living !== "object" || Array.isArray(living)) {
    err("$.living", "must be an object");
    return { ok: false, errors };
  }

  if (!Array.isArray(living.sources) || living.sources.length === 0) {
    err("$.living.sources", "must be a non-empty array");
    return { ok: false, errors };
  }
  if (living.sources.length > LIVING_LIMITS.maxSources) {
    err("$.living.sources", `at most ${LIVING_LIMITS.maxSources} sources`);
  }

  if (living.room !== undefined) {
    if (typeof living.room !== "object") err("$.living.room", "must be an object");
    else {
      for (const k of ["size", "brightness", "reflectivity", "enclosure"]) {
        const v = living.room[k];
        if (v !== undefined && !(typeof v === "number" && v >= 0 && v <= 1)) {
          err(`$.living.room.${k}`, "must be a number 0..1");
        }
      }
      if (living.room.decaySec !== undefined) {
        const d = living.room.decaySec;
        if (!(typeof d === "number" && d >= 0.05 && d <= 12)) {
          err("$.living.room.decaySec", "must be 0.05..12 seconds");
        }
      }
    }
  }

  const ids = new Set();
  living.sources.forEach((s, i) => {
    const p = `$.living.sources[${i}]`;
    if (!s || typeof s !== "object") return err(p, "must be an object");

    if (typeof s.id !== "string" || !/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}$/.test(s.id)) {
      err(`${p}.id`, "must be a valid identifier");
    } else if (ids.has(s.id)) {
      err(`${p}.id`, `duplicate source id "${s.id}"`);
    } else {
      ids.add(s.id);
    }

    if (!KINDS.has(s.kind)) err(`${p}.kind`, "must be bed, interval or burst");

    if (s.position !== undefined) {
      if (typeof s.position !== "object") err(`${p}.position`, "must be an object");
      else {
        if (s.position.x !== undefined && !(s.position.x >= -1 && s.position.x <= 1)) {
          err(`${p}.position.x`, "must be -1..1");
        }
        if (s.position.y !== undefined && !(s.position.y >= 0 && s.position.y <= 1)) {
          err(`${p}.position.y`, "must be 0..1");
        }
      }
    }

    // Audio binding: exactly one of a bank id or a procedural generator.
    const hasSound = s.sound !== undefined;
    const hasProc = s.procedural !== undefined;
    if (hasSound && hasProc) err(p, "give either sound or procedural, not both");
    if (!hasSound && !hasProc) err(p, "must have sound or procedural");
    if (hasSound) {
      if (typeof s.sound !== "string") err(`${p}.sound`, "must be a string id");
      else if (!soundIds.has(s.sound)) err(`${p}.sound`, `unknown sound "${s.sound}"`);
    }
    if (hasProc) {
      const table = s.kind === "bed" ? BED_MATERIALS : PROCEDURAL_SOURCES;
      if (!table[s.procedural]) {
        err(`${p}.procedural`, `unknown generator "${s.procedural}" for kind ${s.kind}`);
      }
    }

    if (s.behaviour !== undefined) {
      const b = s.behaviour;
      if (typeof b !== "object") err(`${p}.behaviour`, "must be an object");
      else {
        if (b.gainDb !== undefined && !(b.gainDb >= -96 && b.gainDb <= 24)) {
          err(`${p}.behaviour.gainDb`, "must be -96..24");
        }
        if (b.meanInterval !== undefined &&
            !(b.meanInterval >= LIVING_LIMITS.minInterval && b.meanInterval <= LIVING_LIMITS.maxInterval)) {
          err(`${p}.behaviour.meanInterval`, `must be ${LIVING_LIMITS.minInterval}..${LIVING_LIMITS.maxInterval}`);
        }
        for (const k of ["probability", "intervalJitter", "driftDepth", "wander"]) {
          if (b[k] !== undefined && !(b[k] >= 0 && b[k] <= 1)) {
            err(`${p}.behaviour.${k}`, "must be 0..1");
          }
        }
        if (b.driftRate !== undefined && !(b.driftRate > 0 && b.driftRate <= 5)) {
          err(`${p}.behaviour.driftRate`, "must be >0 and <=5");
        }
        if (b.clusterSize !== undefined && !(Number.isInteger(b.clusterSize) && b.clusterSize >= 1 && b.clusterSize <= 8)) {
          err(`${p}.behaviour.clusterSize`, "must be an integer 1..8");
        }
        if (b.tailSec !== undefined && !(b.tailSec >= 0 && b.tailSec <= 20)) {
          err(`${p}.behaviour.tailSec`, "must be 0..20");
        }
      }
    }

    if (s.relation !== undefined) {
      const r = s.relation;
      if (typeof r !== "object") err(`${p}.relation`, "must be an object");
      else {
        for (const key of ["requiresSource", "suppressedBy", "boostWith"]) {
          if (r[key] === undefined) continue;
          if (typeof r[key] !== "string") err(`${p}.relation.${key}`, "must be a source id");
          else if (r[key] === s.id) err(`${p}.relation.${key}`, "a source cannot relate to itself");
        }
        if (r.boostFactor !== undefined && !(r.boostFactor >= 0.1 && r.boostFactor <= 8)) {
          err(`${p}.relation.boostFactor`, "must be 0.1..8");
        }
      }
    }
  });

  // Relations must reference ids that exist, and must not form a cycle.
  living.sources.forEach((s, i) => {
    const p = `$.living.sources[${i}]`;
    const r = s.relation ?? {};
    for (const key of ["requiresSource", "suppressedBy", "boostWith"]) {
      if (r[key] !== undefined && !ids.has(r[key])) {
        err(`${p}.relation.${key}`, `unknown source "${r[key]}"`);
      }
    }
  });
  const cycle = findCycle(living.sources);
  if (cycle) err("$.living.sources", `relation cycle: ${cycle.join(" -> ")}`);

  return { ok: errors.length === 0, errors };
}

/** Detect a dependency cycle through requiresSource/suppressedBy. */
function findCycle(sources) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const state = new Map(); // 0 unvisited, 1 in stack, 2 done
  const stack = [];

  const visit = (id) => {
    const st = state.get(id) ?? 0;
    if (st === 1) return [...stack.slice(stack.indexOf(id)), id];
    if (st === 2) return null;
    state.set(id, 1);
    stack.push(id);
    const s = byId.get(id);
    const r = s?.relation ?? {};
    for (const key of ["requiresSource", "suppressedBy"]) {
      const next = r[key];
      if (!next || !byId.has(next)) continue;
      const c = visit(next);
      if (c) return c;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };

  for (const s of sources) {
    const c = visit(s.id);
    if (c) return c;
  }
  return null;
}

/**
 * Convert a validated `living` block into the internal environment spec.
 *
 * This is where user input becomes something the engine can simulate: defaults are
 * filled in, and the result uses exactly the same shape as the built-in
 * environments so nothing downstream needs to care where it came from.
 */
export function livingToSpec(living, { id = "custom", title = null } = {}) {
  return {
    id,
    title: title || living.title || id,
    description: living.description || "",
    room: {
      size: clamp(living.room?.size ?? 0.5, 0, 1),
      brightness: clamp(living.room?.brightness ?? 0.5, 0, 1),
      reflectivity: clamp(living.room?.reflectivity ?? 0.4, 0, 1),
      decaySec: living.room?.decaySec ?? 1.2,
      enclosure: clamp(living.room?.enclosure ?? 0.4, 0, 1),
    },
    sources: living.sources.map((s, i) => ({
      id: s.id ?? `src${i}`,
      kind: s.kind,
      sound: s.sound ?? null,
      procedural: s.procedural ?? null,
      synthetic: s.procedural !== undefined,
      position: {
        x: clamp(s.position?.x ?? 0, -1, 1),
        y: clamp(s.position?.y ?? 0.4, 0, 1),
      },
      behaviour: {
        gainDb: s.behaviour?.gainDb ?? (s.kind === "bed" ? -24 : -20),
        meanInterval: s.behaviour?.meanInterval ?? 4,
        intervalJitter: s.behaviour?.intervalJitter ?? 0.7,
        probability: s.behaviour?.probability ?? 0.55,
        driftDepth: s.behaviour?.driftDepth ?? 0.25,
        driftRate: s.behaviour?.driftRate ?? 0.04,
        clusterSize: s.behaviour?.clusterSize ?? 1,
        tailSec: s.behaviour?.tailSec ?? 0,
        wander: s.behaviour?.wander ?? 0.05,
      },
      relation: {
        requiresSource: s.relation?.requiresSource ?? null,
        suppressedBy: s.relation?.suppressedBy ?? null,
        boostWith: s.relation?.boostWith ?? null,
        boostFactor: s.relation?.boostFactor ?? 2.0,
      },
    })),
  };
}
