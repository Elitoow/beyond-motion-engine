/**
 * Soundscape environments.
 *
 * An environment is a recipe, not a recording. Each defines the layers that make
 * up a place, the events that punctuate it, and how both react to intensity,
 * perspective, distance and movement.
 *
 * Layer kinds:
 *   loop    — a looping asset from the soundbank (rain, wind, room tone)
 *   oneShot — sparse events placed by a Poisson process (drips, birds, thunder)
 *   synth   — procedural bed for elements a recording cannot supply or where
 *             synthesis is genuinely better (sub-rumble, air, filtered hiss)
 *
 * Layer levels were calibrated against rendered measurements, not guessed: each
 * environment is designed to land near -24 dBFS RMS as a bed, so scenes mix
 * predictably against each other and against music. A quiet room is quieter than
 * a machine hall, but not by 12 dB.
 */

export const ENVIRONMENTS = {
  rainy_night: {
    id: "rainy_night",
    description: "Rain on a window at night; distant thunder, room tone, occasional drips.",
    loops: [
      { sound: "rain_loop", gainDb: 2, distance: 0.2, panSpread: 0.25, lowpass: 11000, weight: 1.0 },
      { sound: "wind_loop", gainDb: -12, distance: 0.5, panSpread: 0.4, lowpass: 5000, weight: 0.5 },
    ],
    synth: [
      { generator: "rainHiss", gainDb: -14, lowpass: 11000, weight: 0.6 },
      { generator: "roomTone", gainDb: -26, lowpass: 1200, weight: 0.5 },
    ],
    events: [
      { sound: "thunder_distant", perMinute: 2.2, gainDb: 0, distance: 0.85, pan: [-0.5, 0.5] },
      { sound: "rain_drop", perMinute: 14, gainDb: -14, distance: 0.3, pan: [-0.7, 0.7] },
      { sound: "water_drop", perMinute: 5, gainDb: -18, distance: 0.2, pan: [-0.4, 0.4] },
    ],
    interior: { lowpass: 12000, reverb: 0.45, eventDistance: 0.1 },
    exterior: { lowpass: 19000, reverb: 0.3, eventDistance: 0.0 },
    reverb: 0.42,
  },

  quiet_forest: {
    id: "quiet_forest",
    description: "Contemplative woodland: breeze, leaf movement, sparse birds and frogs.",
    loops: [
      { sound: "wind_loop", gainDb: 3, distance: 0.35, panSpread: 0.5, lowpass: 7000, weight: 1.0 },
      { sound: "leaf_rustle", gainDb: -10, distance: 0.4, panSpread: 0.55, lowpass: 7000, weight: 0.5 },
    ],
    synth: [
      { generator: "airBed", gainDb: -12, lowpass: 10000, weight: 0.5 },
    ],
    events: [
      { sound: "bird_chirp", perMinute: 16, gainDb: -8, distance: 0.45, pan: [-0.8, 0.8] },
      { sound: "leaf_rustle", perMinute: 22, gainDb: -16, distance: 0.28, pan: [-0.8, 0.8] },
      { sound: "frog_croak", perMinute: 6, gainDb: -14, distance: 0.5, pan: [-0.6, 0.6] },
      { sound: "water_drop", perMinute: 3, gainDb: -20, distance: 0.4, pan: [-0.5, 0.5] },
    ],
    interior: { lowpass: 7000, reverb: 0.4, eventDistance: 0.2 },
    exterior: { lowpass: 18000, reverb: 0.26, eventDistance: 0.0 },
    reverb: 0.3,
  },

  distant_city: {
    id: "distant_city",
    description: "Urban ambience heard from inside a sheltered space; depth and distance.",
    loops: [
      { sound: "engine_idle", gainDb: 4, distance: 0.55, panSpread: 0.35, lowpass: 2600, weight: 1.0 },
      { sound: "wind_loop", gainDb: -8, distance: 0.6, panSpread: 0.3, lowpass: 3200, weight: 0.45 },
    ],
    synth: [
      { generator: "cityRumble", gainDb: -16, lowpass: 1600, weight: 1.0 },
      { generator: "roomTone", gainDb: -26, lowpass: 1000, weight: 0.5 },
    ],
    events: [
      { sound: "engine_idle", perMinute: 2.5, gainDb: -2, distance: 0.75, pan: [-0.6, 0.6] },
      { sound: "metal_clang", perMinute: 1.2, gainDb: -16, distance: 0.7, pan: [-0.7, 0.7] },
      { sound: "door_close", perMinute: 1.0, gainDb: -18, distance: 0.45, pan: [-0.4, 0.4] },
    ],
    interior: { lowpass: 5500, reverb: 0.38, eventDistance: 0.3 },
    exterior: { lowpass: 16000, reverb: 0.22, eventDistance: 0.0 },
    reverb: 0.36,
  },

  industrial_room: {
    id: "industrial_room",
    description: "Machine room: mechanical rhythm, metal resonance, low pressure.",
    loops: [
      { sound: "machine_run", gainDb: -1, distance: 0.25, panSpread: 0.2, lowpass: 6000, weight: 1.0 },
      { sound: "engine_idle", gainDb: -10, distance: 0.45, panSpread: 0.25, lowpass: 1800, weight: 0.4 },
    ],
    synth: [
      { generator: "machineHum", gainDb: -12, lowpass: 2400, weight: 0.8 },
      { generator: "roomTone", gainDb: -22, lowpass: 1400, weight: 0.4 },
    ],
    events: [
      { sound: "mechanical_clunk", perMinute: 9, gainDb: -8, distance: 0.35, pan: [-0.8, 0.8] },
      { sound: "metal_clang", perMinute: 5, gainDb: -12, distance: 0.45, pan: [-0.8, 0.8] },
      { sound: "ratchet", perMinute: 4, gainDb: -16, distance: 0.4, pan: [-0.6, 0.6] },
      { sound: "lever", perMinute: 3, gainDb: -16, distance: 0.45, pan: [-0.6, 0.6] },
    ],
    interior: { lowpass: 6500, reverb: 0.5, eventDistance: 0.1 },
    exterior: { lowpass: 15000, reverb: 0.3, eventDistance: 0.0 },
    reverb: 0.44,
  },
};

export function getEnvironment(name) {
  const env = ENVIRONMENTS[name];
  if (!env) {
    throw new RangeError(`Unknown environment "${name}". Available: ${Object.keys(ENVIRONMENTS).join(", ")}`);
  }
  return env;
}

export const ENVIRONMENT_NAMES = Object.keys(ENVIRONMENTS);
