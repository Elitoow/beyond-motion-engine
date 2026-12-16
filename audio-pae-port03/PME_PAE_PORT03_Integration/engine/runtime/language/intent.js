/**
 * L1 — Intent Sound.
 *
 * A small model should be able to say "rainy night, nostalgic piano, 20 seconds"
 * and get a valid project. L1 is a thin, alias-driven expansion over L2; it
 * never adds capability that L2 does not have, it only fills in structure.
 *
 * L1 input:
 *   {
 *     "pae": "0.1",
 *     "duration": 20,
 *     "seed": 42,
 *     "scene": "rainy night",
 *     "mood": "nostalgic",
 *     "instrument": "soft piano",
 *     "intensity": 0.6,
 *     "events": [{ "time": 8, "sound": "distant thunder", "distance": "far" }]
 *   }
 *
 * Everything is optional except duration. Unknown aliases are reported, not
 * silently dropped.
 */

export const SCENE_ALIASES = {
  rainy_night: "rainy_night", rain: "rainy_night", "rainy night": "rainy_night",
  night_rain: "rainy_night", storm: "rainy_night", "rain on window": "rainy_night",
  quiet_forest: "quiet_forest", forest: "quiet_forest", woods: "quiet_forest",
  nature: "quiet_forest", birds: "quiet_forest",
  distant_city: "distant_city", city: "distant_city", urban: "distant_city",
  "city night": "distant_city", street: "distant_city",
  industrial_room: "industrial_room", industrial: "industrial_room",
  machine: "industrial_room", factory: "industrial_room", "machine room": "industrial_room",
};

export const MOOD_ALIASES = {
  nostalgic: "nostalgic", nostalgia: "nostalgic", warm: "nostalgic", bittersweet: "nostalgic",
  melancholic: "melancholic", melancholy: "melancholic", sad: "melancholic",
  sorrowful: "melancholic", lonely: "melancholic",
  suspense: "suspense", tense: "suspense", tension: "suspense", dark: "suspense",
  ominous: "suspense", horror: "suspense",
  wonder: "wonder", awe: "wonder", hopeful: "wonder", magical: "wonder", bright: "wonder",
};

export const INSTRUMENT_ALIASES = {
  soft_piano: "inst_piano", piano: "inst_piano", upright_piano: "inst_piano",
  strings: "inst_violin_arco", violin: "inst_violin_arco", violins: "inst_violin_arco",
  cello: "inst_cello", cellos: "inst_cello",
  harp: "inst_harp",
  flute: "inst_flute",
  organ: "inst_organ",
  percussion: "inst_percussion", bells: "inst_percussion", mallets: "inst_percussion",
};

export const SOUND_ALIASES = {
  "distant thunder": "thunder_distant", thunder: "thunder_distant",
  "thunder crack": "thunder_crack", "close thunder": "thunder_crack",
  rain: "rain_burst", "rain drop": "rain_drop", raindrop: "rain_drop",
  "bird chirp": "bird_chirp", bird: "bird_chirp", birds: "bird_chirp",
  footsteps: "step_wood", "footsteps wood": "step_wood", "footsteps gravel": "step_gravel",
  door: "door_close", "door open": "door_open", "door close": "door_close",
  "metal hit": "metal_clang", metal: "metal_clang", "glass break": "glass_break",
  impact: "impact_hard", "soft impact": "impact_soft", "hard impact": "impact_hard",
  whoosh: "whoosh", riser: "riser", boom: "boom_low", "low boom": "boom_low",
  shimmer: "shimmer", "mechanical clunk": "mechanical_clunk", clunk: "mechanical_clunk",
  engine: "engine_idle", "engine idle": "engine_idle",
  water: "water_drop", "water drop": "water_drop", splash: "splash",
  "fire crackle": "fire_crackle", fire: "fire_crackle",
  wind: "wind_gust", "wind gust": "wind_gust",
  "ocean wave": "ocean_wave", waves: "ocean_wave",
  bubble: "bubble", thud: "thud", swing: "swing", toss: "toss",
  ratchet: "ratchet", lever: "lever", "lock open": "lock_open", lock: "lock_open",
  button: "button_click", "button click": "button_click",
  fabric: "fabric_touch", "fabric touch": "fabric_touch",
  "rock crumble": "rock_crumble", "wood break": "wood_break",
  "machine run": "machine_run", machine: "machine_run",
  "leaf rustle": "leaf_rustle", leaves: "leaf_rustle",
  frog: "frog_croak", "frog croak": "frog_croak",
  "cinematic hit": "cinematic_hit", "reverse whoosh": "reverse_whoosh",
  faller: "faller", ignite: "ignite",
};

function normalise(text) {
  return String(text || "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

/**
 * Expand an L1 intent document into a full L2 project.
 * @returns {{project: object, notes: string[]}}
 */
export function intentToProject(l1) {
  if (!l1 || typeof l1 !== "object") throw new TypeError("L1 intent must be an object");
  const notes = [];
  const project = {
    pae: l1.pae || "0.1",
    duration: l1.duration ?? 20,
  };
  if (l1.seed !== undefined) project.seed = l1.seed;
  if (l1.sampleRate !== undefined) project.sampleRate = l1.sampleRate;
  if (l1.title) project.title = l1.title;

  const sceneKey = normalise(l1.scene ?? l1.environment);
  if (sceneKey) {
    const type = SCENE_ALIASES[sceneKey] || (l1.environment && l1.environment.type);
    if (!type) {
      notes.push(`Unknown scene "${l1.scene ?? l1.environment}"; no environment generated. Known: ${Object.keys(SCENE_ALIASES).join(", ")}`);
    } else {
      const env = typeof l1.environment === "object" ? { ...l1.environment } : {};
      project.environment = {
        type,
        perspective: l1.perspective || env.perspective || "exterior",
        intensity: l1.intensity ?? env.intensity ?? 0.5,
        density: l1.density ?? env.density ?? 0.5,
        distance: l1.distance ?? env.distance ?? 0.4,
        movement: l1.movement ?? env.movement ?? 0.3,
      };
    }
  }

  const moodKey = normalise(l1.mood ?? l1.style ?? l1.emotion);
  if (moodKey) {
    const style = MOOD_ALIASES[moodKey] || (l1.music && l1.music.style);
    if (!style) {
      notes.push(`Unknown mood "${l1.mood ?? l1.style ?? l1.emotion}"; no music generated. Known: ${Object.keys(MOOD_ALIASES).join(", ")}`);
    } else {
      const music = typeof l1.music === "object" ? { ...l1.music } : {};
      let instrument = l1.instrument ?? music.instrument ?? null;
      if (instrument) {
        const norm = normalise(instrument);
        instrument = INSTRUMENT_ALIASES[norm] || instrument;
        if (!INSTRUMENT_ALIASES[norm] && !/^inst_/.test(instrument)) {
          notes.push(`Unknown instrument "${l1.instrument}"; using the profile default.`);
          instrument = null;
        }
      }
      project.music = {
        style,
        intensity: l1.intensity ?? music.intensity ?? 0.5,
        ...(instrument ? { instrument } : {}),
        ...(music.key ? { key: music.key } : {}),
        ...(music.tempo ? { tempo: music.tempo } : {}),
      };
    }
  }

  if (Array.isArray(l1.events)) {
    project.events = l1.events.map((ev) => {
      if (!ev || typeof ev !== "object") return ev;
      const out = { ...ev };
      if (typeof out.sound === "string") {
        const norm = normalise(out.sound);
        if (SOUND_ALIASES[norm]) out.sound = SOUND_ALIASES[norm];
        else if (!/^[a-z0-9_]+$/.test(out.sound)) {
          notes.push(`Event sound "${out.sound}" is not a known alias; passed through for validation.`);
        }
      }
      return out;
    });
  }

  // L1 may also carry a mix/master hint; pass through untouched.
  if (l1.mix) project.mix = l1.mix;
  if (l1.master) project.master = l1.master;

  return { project, notes };
}

/**
 * Fill sensible defaults on an L2 project that omits optional fields.
 * Does not invent content: if there is no environment and no music, it says so.
 */
export function inferProject(partial) {
  const project = { pae: "0.1", ...partial };
  if (project.seed === undefined) project.seed = 0;
  if (project.duration === undefined) project.duration = 20;
  return project;
}
