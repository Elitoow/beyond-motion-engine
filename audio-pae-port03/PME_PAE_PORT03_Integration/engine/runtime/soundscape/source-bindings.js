#!/usr/bin/env node
/**
 * Attach a concrete audio source to every ecosystem source.
 *
 * Kept separate from living-environments.js so that the *behaviour* of a source
 * (interval, position, relations) stays independent of *what it sounds like*.
 * Swapping a recording for a better one should not change the ecosystem.
 *
 * Every binding states whether it is a recording (bank) or synthesis, because
 * the distinction has to survive into the manifest and the report.
 */

export const SOURCE_BINDINGS = {
  // ------------------------------------------------------- quiet_workshop --
  quiet_workshop: {
    room_tone:       { procedural: "room_tone",   synthetic: true,  note: "dark noise bed" },
    structure_creak: { sound: "lever",            synthetic: false },
    drip:            { sound: "water_drop",       synthetic: false },
    wind_gap:        { sound: "wind_gust",        synthetic: false },
    clock_tick:      { sound: "button_click",     synthetic: false, note: "closest available tick" },
  },

  // ---------------------------------------------------------- forest_dawn --
  forest_dawn: {
    leaves:          { procedural: "foliage",     synthetic: true },
    canopy_wind:     { procedural: "canopy",      synthetic: true },
    bird_far:        { sound: "bird_chirp",       synthetic: false },
    bird_near:       { sound: "bird_chirp",       synthetic: false },
    insects:         { procedural: "insects",     synthetic: true },
    owl:             { unbound: true, reason: "no verified CC0 owl recording; scene designed without it" },
  },

  // --------------------------------------------------------- house_storm --
  house_storm: {
    rain_roof:       { procedural: "rain_surface",  synthetic: true,  note: "granular rain bed" },
    rain_window:     { procedural: "rain_glass",    synthetic: true,  note: "brighter, pane resonance" },
    wind_outside:    { procedural: "storm_wind",    synthetic: true },
    thunder:         { sound: "thunder_distant",    synthetic: false },
    house_creak:     { sound: "lever",              synthetic: false },
    gutter:          { sound: "water_drop",         synthetic: false },
    window_tap:      { sound: "rain_drop",          synthetic: false },
  },

  // --------------------------------------------------- residential_night --
  residential_night: {
    night_air:       { procedural: "night_air",   synthetic: true },
    distant_hum:     { sound: "engine_idle",      synthetic: false },
    dog:             { unbound: true, reason: "no verified CC0 dog recording; scene designed without it" },
    gate:            { sound: "metal_clang",      synthetic: false },
    steps:           { sound: "step_gravel",      synthetic: false },
    car_pass:        { sound: "engine_idle",      synthetic: false },
  },

  // ----------------------------------------------------------- car_moving --
  car_moving: {
    engine:          { sound: "engine_idle",      synthetic: false },
    road_tyres:      { procedural: "tyre_road",   synthetic: true },
    window_wind:     { procedural: "window_wind", synthetic: true },
    cabin:           { procedural: "cabin",       synthetic: true },
    surface_change:  { sound: "rock_crumble",     synthetic: false },
    wipers:          { sound: "button_click",     synthetic: false, note: "weak; flagged" },
  },

  // --------------------------------------------------- industrial_distant --
  industrial_distant: {
    plant_rumble:    { sound: "machine_run",      synthetic: false },
    compressor:      { sound: "machine_run",      synthetic: false },
    hammer:          { sound: "metal_clang",      synthetic: false },
    metal_impact:    { sound: "metal_clang",      synthetic: false },
    whistle:         { procedural: "factory_whistle", synthetic: true },
  },
};

/** Merge bindings into an environment spec, returning a new object. */
export function bindEnvironment(env, environmentId) {
  const map = SOURCE_BINDINGS[environmentId] ?? {};
  return {
    ...env,
    sources: env.sources.map((s) => ({ ...s, ...(map[s.id] ?? {}) })),
  };
}
