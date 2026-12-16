/**
 * Field bindings — what each environment bed actually sounds like in 0.2.1.
 *
 * Keys are the real source ids from living-environments.js. In 0.2 every
 * continuous layer was a procedural material (`room_tone`, `cabin`, `storm_wind`,
 * `foliage`); the audit in docs/PAE_WIND_AUDIT.md shows those beds put 27-95 % of
 * their energy in the 100-1200 Hz band, which is exactly what the ear calls wind.
 * Six different places therefore shared one texture.
 *
 * So every bed here is a real recording. `field` lists candidates in preference
 * order; the renderer picks one by seeded choice and continues into a second
 * recording when the first runs out, so no material repeats at the same alignment.
 *
 * `target` is the level this layer should reach in the mix, in dBFS RMS, and it is
 * a mix decision rather than a normalisation. It has to be stated in dB: the
 * recordings arrive spanning 40 dB, so a linear factor would mean "0.5 of whatever
 * this file happened to be recorded at" — which left the quiet ones inaudible.
 * The relative order below is the artistic choice: a forest floor is quiet, a
 * storm is loud, and a cabin floor must sit under the music that may join it.
 */

export const FIELD_BINDINGS = {
  // ------------------------------------------------------- A quiet workshop --
  // Festival 03 scored this 4/10 with a substituted apartment room tone. The bank
  // now holds two recordings made inside an actual workshop: the Taipei railway
  // workshop and a walk through a former workshop at Punto Franco Nord. The first
  // is used for the room, the second for the outside-the-building bleed.
  //
  // Reverb is still not added: both recordings were made inside the space they
  // describe, so their acoustics are already present.
  quiet_workshop: {
    room_tone: { field: ["workshop_far", "workshop_walk"], target: -33, note: "recorded inside a workshop" },
  },

  // ---------------------------------------------------------- B forest dawn --
  // The forest recording already contains birds recorded on location, so a
  // separate bird bed would double them. `canopy_wind` is real air and water at
  // low level rather than synthetic canopy noise.
  forest_dawn: {
    leaves: { field: ["forest_day"], target: -26, note: "forest at midday, birds included" },
    canopy_wind: { field: ["breeze", "stream"], target: -38, note: "air and water, low level" },
  },

  // --------------------------------------------------------- C house storm --
  // Rain on a roof is a real recording, not a granular synthesis of rain. The room
  // tone underneath matters: without it the rain sounds like a file, not like a
  // house with weather outside it.
  house_storm: {
    rain_roof: { field: ["heavy_rain", "forest_rain"], target: -27, note: "real rain, roof perspective" },
    rain_window: { field: ["rain_soft"], target: -33, note: "softer rain at the glass" },
    wind_outside: { field: ["wind", "breeze"], target: -44, note: "wind outside, heavily attenuated" },
  },

  // --------------------------------------------------- D residential night --
  // Festival 03 scored this 5/10 with a daytime city recording. The bank now holds
  // a street recorded under a road bridge in a town, which is the right kind of
  // place: residential infrastructure with traffic passing overhead.
  //
  // `low_ambience` is no longer used anywhere. It is `amb_eerie_ambience.ogg` from
  // a game's horror set, and the owner heard exactly that: "parece que saíram de
  // um filme de terror". A licence does not make a recording the place it claims.
  residential_night: {
    night_air: { field: ["street_bridge"], target: -31, note: "residential street, recorded on site" },
    distant_hum: { field: ["highway", "city_ambience_2"], target: -38, note: "distant road" },
  },

  // ----------------------------------------------------------- E car moving --
  // Festival 03 scored the plain recording 2/10 here because there was nothing
  // better than outdoor traffic with a cabin filter on top. The bank now holds a
  // CC0 recording made from a car seat, 7:30 of driving up a forest service road:
  // the engine, the road, the suspension and the cabin are all real and all
  // already in the right perspective.
  //
  // The first version of this binding routed `car_interior` through BOTH the engine
  // and the road bed. Correlation between the two layers measured 1.00 — the same
  // signal twice, in phase, which is 6 dB of the same material and a comb filter,
  // not a richer bed. Lowering one of them would still be the same recording twice.
  // So `road_tyres` is left unbound and therefore silent: the in-car recording
  // already contains the road, and adding it again is duplication regardless of the
  // level it is played at.
  car_moving: {
    engine: { field: ["car_interior"], target: -26, note: "recorded inside a moving car; contains road and engine" },
    window_wind: { field: ["air_vent"], target: -42, note: "real airflow past the glass" },
    cabin: { field: ["air_conditioner"], target: -40, note: "real cabin ventilation" },
    // Deliberately silent: the recording in `engine` is already the road.
    road_tyres: { suppressed: true, reason: "duplicates the engine bed (same recording, correlation 1.00)" },
  },

  // --------------------------------------------------- F industrial distant --
  // Festival 03 scored this 6/10 when the war ambience was used alone. The bank now
  // holds two recordings of real industrial sites: an abandoned factory interior
  // and a 60-minute on-site industrial soundscape in Charleroi. `amb_war_distant`
  // is retired — it was a war ambience, and nothing about its licence made it a
  // factory.
  industrial_distant: {
    plant_rumble: { field: ["industrial_plant", "factory_floor"], target: -28, note: "industrial site, recorded on site" },
    compressor: { field: ["factory_floor", "machine_hall"], target: -35, note: "factory interior" },
  },
};

/**
 * Punctual events — unchanged audio from 0.2, re-levelled for an absolute mix.
 *
 * The owner's verdict was that the ambience sounded artificial; the events were
 * not the problem, and the composer and its one-shots are approved work. The
 * one-shot *assignments* are therefore carried over verbatim, so the only variable
 * in the A/B is the bed substrate.
 *
 * The one thing that had to change is `attackDb`, and the reason is measurable.
 * 0.2's `gainDb` values (-20 to -26) were tuned against a master that
 * renormalised the whole scene by about +15 dB. With levels now absolute, those
 * numbers put every event 5-18 dB *under* its own bed — verified with
 * tools/acquire/verify_events.py, not assumed. That is exactly the defect the
 * owner heard in 0.2 (sources present in the code, absent in the air), so it
 * cannot be allowed to survive the rewrite.
 *
 * `attackDb` is how far above the scene's own floor this event's transient should
 * land, in dB. It is relative rather than absolute on purpose. A real recording's
 * level moves: the forest bed here rises about 6 dB when a gust moves the canopy,
 * and three insect events set at a fixed absolute level vanished for exactly those
 * seconds. A relative margin keeps an event audible in a loud instant without
 * making it loud everywhere — decided by measurement, not guessed.
 *
 * A drip in a quiet workshop sits barely above the floor; a thunderclap is loud
 * because it is loud. The renderer computes the actual gain from the bank's
 * measured peak and the bed's local level, so this stays true whichever variant
 * plays and wherever in the scene it lands.
 *
 * Two entries remain deliberately unbound, with the reason recorded: no verifiable
 * CC0 owl or dog recording exists, and a mathematical imitation was judged worse
 * than the omission.
 */
export const EVENT_BINDINGS = {
  quiet_workshop: {
    structure_creak: { sound: "lever", synthetic: false, attackDb: 6 },
    drip: { sound: "water_drop", synthetic: false, attackDb: 8 },
    wind_gap: { sound: "wind_gust", synthetic: false, attackDb: 5 },
    clock_tick: { sound: "button_click", synthetic: false, attackDb: 3, note: "closest available tick" },
  },
  forest_dawn: {
    bird_far: { sound: "bird_chirp", synthetic: false, attackDb: 5 },
    bird_near: { sound: "bird_chirp", synthetic: false, attackDb: 9 },
    // Insects sit above the forest floor deliberately: a summer forest with an
    // inaudible insect layer is not a forest, it is a recording of trees.
    insects: { sound: "leaf_rustle", synthetic: false, attackDb: 5, note: "was synthetic in 0.2; real rustle" },
    owl: { unbound: true, reason: "no verified CC0 owl recording; scene designed without it" },
  },
  house_storm: {
    thunder: { sound: "thunder_distant", synthetic: false, attackDb: 17 },
    house_creak: { sound: "lever", synthetic: false, attackDb: 4 },
    gutter: { sound: "water_drop", synthetic: false, attackDb: 5 },
    window_tap: { sound: "rain_drop", synthetic: false, attackDb: 6 },
  },
  residential_night: {
    dog: { unbound: true, reason: "no verified CC0 dog recording; scene designed without it" },
    gate: { sound: "metal_clang", synthetic: false, attackDb: 7 },
    steps: { sound: "step_gravel", synthetic: false, attackDb: 5 },
    car_pass: { sound: "engine_idle", synthetic: false, attackDb: 8, note: "short; a passing car is a distant event" },
  },
  car_moving: {
    surface_change: { sound: "rock_crumble", synthetic: false, attackDb: 6 },
    // Wipers work against a cabin floor that never drops; a small margin is right.
    wipers: { sound: "button_click", synthetic: false, attackDb: 5, note: "weak source; flagged" },
  },
  industrial_distant: {
    hammer: { sound: "metal_clang", synthetic: false, attackDb: 6 },
    metal_impact: { sound: "metal_clang", synthetic: false, attackDb: 11 },
    whistle: { procedural: "factory_whistle", synthetic: true, gainDb: -18, note: "no real recording available" },
  },
};

/**
 * Per-environment space filter for the bed bus.
 *
 * This exists for one purpose: to model a perspective that the recording does NOT
 * already have. A street recorded outdoors and heard from inside a car needs the
 * cabin imposed on it. But a recording made from a car seat already carries the
 * cabin — filtering it again would be the same double-processing mistake as adding
 * reverb to a recording that already has its room.
 *
 * So the filter is now nearly transparent wherever the new recordings already
 * contain the right perspective:
 *
 *   car_moving      the bank now holds a real in-car recording, so the 1500 Hz
 *                   cabin lowpass was removed. It was correct for outdoor traffic
 *                   and is wrong for a recording made from the driver's seat.
 *   quiet_workshop  recorded inside a workshop; only a gentle high-pass to remove
 *                   subsonic rumble.
 *   industrial      recorded on site at distance; a mild low-pass for air.
 *
 * What remains is air absorption and DC removal, not a re-modelling of the space.
 */
export const BED_SPACE = {
  quiet_workshop: { lowpass: 14000, highpass: 40, note: "recorded inside; barely touched" },
  forest_dawn: { lowpass: 16000, highpass: 32, note: "open air, untouched" },
  house_storm: { lowpass: 4600, highpass: 50, note: "interior: walls cut the outside" },
  residential_night: { lowpass: 11000, highpass: 38, note: "outdoor recording, mild air loss" },
  car_moving: { lowpass: 16000, highpass: 45, note: "the recording IS the cabin; no second filter" },
  industrial_distant: { lowpass: 7000, highpass: 30, note: "distance and open air" },
};

/** Merge field bindings into an environment spec. */
export function bindFieldEnvironment(env, environmentId) {
  const map = FIELD_BINDINGS[environmentId] ?? {};
  const events = EVENT_BINDINGS[environmentId] ?? {};
  return {
    ...env,
    sources: env.sources.map((s) => {
      const b = map[s.id] ?? events[s.id];
      return b ? { ...s, ...b } : s;
    }),
  };
}

/** Which bed sources in an environment have no field binding. */
export function unboundBeds(env, environmentId) {
  const map = FIELD_BINDINGS[environmentId] ?? {};
  return env.sources
    .filter((s) => s.kind === "bed" && !map[s.id])
    .map((s) => s.id);
}
