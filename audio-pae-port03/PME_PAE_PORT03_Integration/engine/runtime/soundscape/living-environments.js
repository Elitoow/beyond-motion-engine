/**
 * Living environments — 0.2.
 *
 * Each entry is an ecosystem: persistent sources with positions, behaviours and
 * causal relations, plus a room. The goal is not more sound; several of these are
 * deliberately sparse. The goal is that each sound has a reason to exist at the
 * moment it happens, and that the room is always doing something.
 *
 * Causal relations used here:
 *   requiresSource  — a bird does not sing while the wind is gusting hard
 *   suppressedBy    — thunder ducks the fine detail
 *   boostWith       — drips increase while rain is heavy
 *
 * Positions: x = -1 left .. +1 right; y = 0 at the listener .. 1 far away.
 */

export const LIVING_ENVIRONMENTS = {
  // ---------------------------------------------------------------- A ----
  quiet_workshop: {
    id: "quiet_workshop",
    title: "Oficina mecânica silenciosa",
    description:
      "Oficina vazia. Estrutura de madeira e metal acomodando, vento entrando por frestas, " +
      "gotejamento ocasional, um relógio distante. Quase silêncio, mas nunca morto.",
    room: { size: 0.35, brightness: 0.4, reflectivity: 0.45, decaySec: 0.9, enclosure: 0.85 },
    sources: [
      {
        id: "room_tone", kind: "bed",
        position: { x: 0, y: 0.2 },
        behaviour: { gainDb: -26, driftDepth: 0.2, driftRate: 0.03 },
      },
      {
        id: "structure_creak", kind: "interval",
        position: { x: -0.3, y: 0.45 },
        behaviour: {
          gainDb: -22, meanInterval: 9.5, intervalJitter: 0.95, probability: 0.4,
          driftDepth: 0.1, clusterSize: 1, tailSec: 0.8,
        },
      },
      {
        id: "drip", kind: "interval",
        position: { x: 0.42, y: 0.55 },
        behaviour: {
          gainDb: -24, meanInterval: 5.5, intervalJitter: 0.85, probability: 0.45,
          clusterSize: 2, tailSec: 0.25,
        },
      },
      {
        id: "wind_gap", kind: "interval",
        position: { x: -0.6, y: 0.8 },
        behaviour: {
          gainDb: -23, meanInterval: 7.0, intervalJitter: 0.9, probability: 0.35,
          clusterSize: 1, tailSec: 1.6,
        },
      },
      {
        id: "clock_tick", kind: "interval",
        position: { x: 0.55, y: 0.62 },
        behaviour: {
          gainDb: -26, meanInterval: 2.0, intervalJitter: 0.02, probability: 0.85,
          clusterSize: 1, tailSec: 0.05,
        },
      },
    ],
  },

  // ---------------------------------------------------------------- B ----
  forest_dawn: {
    id: "forest_dawn",
    title: "Floresta ao amanhecer",
    description:
      "Amanhecer em mata fechada. Camadas de folhagem, pássaros que crescem em atividade " +
      "conforme a luz aumenta, insetos, uma coruja que se cala. Nunca repete.",
    room: { size: 0.85, brightness: 0.65, reflectivity: 0.25, decaySec: 1.8, enclosure: 0.05 },
    sources: [
      {
        id: "leaves", kind: "bed",
        position: { x: 0, y: 0.35 },
        behaviour: { gainDb: -21, driftDepth: 0.35, driftRate: 0.05 },
      },
      {
        id: "canopy_wind", kind: "bed",
        position: { x: 0.2, y: 0.6 },
        behaviour: { gainDb: -27, driftDepth: 0.45, driftRate: 0.028 },
      },
      {
        id: "bird_far", kind: "interval",
        position: { x: -0.55, y: 0.7 },
        behaviour: {
          gainDb: -16, meanInterval: 3.2, intervalJitter: 0.9, probability: 0.5,
          clusterSize: 4, tailSec: 0.6, wander: 0.35,
        },
      },
      {
        id: "bird_near", kind: "interval",
        position: { x: 0.4, y: 0.3 },
        behaviour: {
          gainDb: -14, meanInterval: 6.5, intervalJitter: 0.95, probability: 0.42,
          clusterSize: 3, tailSec: 0.8, wander: 0.5,
        },
      },
      {
        id: "insects", kind: "interval",
        position: { x: 0.1, y: 0.32 },
        behaviour: {
          gainDb: -21, meanInterval: 1.6, intervalJitter: 0.7, probability: 0.45,
          clusterSize: 2, tailSec: 0.3, wander: 0.4,
        },
      },
      {
        id: "owl", kind: "burst",
        position: { x: -0.75, y: 0.82 },
        behaviour: {
          gainDb: -8, meanInterval: 24, intervalJitter: 0.9, probability: 0.28,
          clusterSize: 2, tailSec: 2.2,
        },
        relation: { suppressedBy: "canopy_wind" },
      },
    ],
  },

  // ---------------------------------------------------------------- C ----
  house_storm: {
    id: "house_storm",
    title: "Interior de uma casa durante uma tempestade",
    description:
      "Chuva batendo no telhado e nas janelas, trovões que abafam tudo, a casa reagindo " +
      "estruturalmente. O espaço interno filtra e distancia o exterior.",
    room: { size: 0.42, brightness: 0.35, reflectivity: 0.5, decaySec: 1.1, enclosure: 0.9 },
    sources: [
      {
        id: "rain_roof", kind: "bed",
        position: { x: 0, y: 0.5 },
        behaviour: { gainDb: -19, driftDepth: 0.4, driftRate: 0.045 },
      },
      {
        id: "rain_window", kind: "bed",
        position: { x: -0.5, y: 0.62 },
        behaviour: { gainDb: -25, driftDepth: 0.3, driftRate: 0.06 },
      },
      {
        id: "wind_outside", kind: "bed",
        position: { x: 0.45, y: 0.8 },
        behaviour: { gainDb: -28, driftDepth: 0.5, driftRate: 0.022 },
      },
      {
        id: "thunder", kind: "burst",
        position: { x: 0.15, y: 0.85 },
        behaviour: {
          gainDb: -8, meanInterval: 11, intervalJitter: 0.85, probability: 0.45,
          clusterSize: 1, tailSec: 3.5,
        },
        relation: { requiresSource: "rain_roof" },
      },
      {
        id: "house_creak", kind: "interval",
        position: { x: -0.25, y: 0.4 },
        behaviour: {
          gainDb: -19, meanInterval: 5.5, intervalJitter: 0.95, probability: 0.4,
          clusterSize: 1, tailSec: 0.9,
        },
      },
      {
        id: "gutter", kind: "interval",
        position: { x: 0.6, y: 0.55 },
        // Gutters drip constantly during heavy rain: a dense, irregular stream,
        // which is what makes the roof feel like it is shedding water.
        behaviour: {
          gainDb: -22, meanInterval: 0.9, intervalJitter: 0.8, probability: 0.55,
          clusterSize: 3, tailSec: 0.3,
        },
        relation: { boostWith: "rain_roof", boostFactor: 1.6 },
      },
      {
        id: "window_tap", kind: "interval",
        position: { x: -0.55, y: 0.58 },
        // Individual drops hitting the glass, distinct from the bed's texture.
        behaviour: {
          gainDb: -23, meanInterval: 1.4, intervalJitter: 0.9, probability: 0.45,
          clusterSize: 2, tailSec: 0.2,
        },
      },
    ],
  },

  // ---------------------------------------------------------------- D ----
  residential_night: {
    id: "residential_night",
    title: "Rua residencial durante a madrugada",
    description:
      "Rua vazia às 3h. Um cão distante, um portão, passos ocasionais, um carro que passa " +
      "e some. Longos períodos em que quase nada acontece.",
    room: { size: 0.7, brightness: 0.45, reflectivity: 0.3, decaySec: 1.4, enclosure: 0.1 },
    sources: [
      {
        id: "night_air", kind: "bed",
        position: { x: 0, y: 0.5 },
        // Night air is the only continuous layer at 3am; it must carry the scene
        // on its own. Quiet, but not inaudible — a room with no floor is silence.
        behaviour: { gainDb: -26, driftDepth: 0.4, driftRate: 0.025 },
      },
      {
        id: "distant_hum", kind: "bed",
        position: { x: -0.4, y: 0.82 },
        behaviour: { gainDb: -29, driftDepth: 0.3, driftRate: 0.018 },
      },
      {
        id: "dog", kind: "burst",
        position: { x: 0.65, y: 0.75 },
        behaviour: {
          gainDb: -20, meanInterval: 14, intervalJitter: 0.95, probability: 0.35,
          clusterSize: 3, tailSec: 1.2, wander: 0.2,
        },
      },
      {
        id: "gate", kind: "interval",
        position: { x: -0.62, y: 0.4 },
        behaviour: {
          gainDb: -23, meanInterval: 17, intervalJitter: 0.95, probability: 0.3,
          clusterSize: 1, tailSec: 0.7,
        },
      },
      {
        id: "steps", kind: "interval",
        position: { x: 0.25, y: 0.55 },
        behaviour: {
          gainDb: -24, meanInterval: 21, intervalJitter: 0.9, probability: 0.35,
          clusterSize: 4, tailSec: 0.5, wander: 0.6,
        },
      },
      {
        id: "car_pass", kind: "burst",
        position: { x: -0.8, y: 0.7 },
        behaviour: {
          gainDb: -18, meanInterval: 26, intervalJitter: 0.9, probability: 0.4,
          clusterSize: 1, tailSec: 4.0,
        },
      },
    ],
  },

  // ---------------------------------------------------------------- E ----
  car_moving: {
    id: "car_moving",
    title: "Interior de um carro em movimento",
    description:
      "Carro em velocidade constante. Motor e rolamento constantes, a superfície mudando " +
      "de asfalto para paralelepípedo, vento pelas janelas, o habitáculo refletindo.",
    room: { size: 0.12, brightness: 0.4, reflectivity: 0.6, decaySec: 0.35, enclosure: 1.0 },
    sources: [
      {
        id: "engine", kind: "bed",
        position: { x: 0.05, y: 0.15 },
        behaviour: { gainDb: -22, driftDepth: 0.18, driftRate: 0.05 },
      },
      {
        id: "road_tyres", kind: "bed",
        position: { x: 0, y: 0.25 },
        behaviour: { gainDb: -24, driftDepth: 0.3, driftRate: 0.07 },
      },
      {
        id: "window_wind", kind: "bed",
        position: { x: 0.55, y: 0.2 },
        behaviour: { gainDb: -29, driftDepth: 0.4, driftRate: 0.06 },
      },
      {
        id: "cabin", kind: "bed",
        position: { x: -0.3, y: 0.15 },
        behaviour: { gainDb: -33, driftDepth: 0.15, driftRate: 0.04 },
      },
      {
        id: "surface_change", kind: "interval",
        position: { x: 0, y: 0.3 },
        behaviour: {
          gainDb: -20, meanInterval: 12, intervalJitter: 0.85, probability: 0.4,
          clusterSize: 1, tailSec: 2.5,
        },
      },
      {
        id: "wipers", kind: "interval",
        position: { x: 0.38, y: 0.18 },
        behaviour: {
          gainDb: -25, meanInterval: 3.4, intervalJitter: 0.12, probability: 0.3,
          clusterSize: 1, tailSec: 0.2,
        },
      },
    ],
  },

  // ---------------------------------------------------------------- F ----
  industrial_distant: {
    id: "industrial_distant",
    title: "Ambiente industrial distante",
    description:
      "Complexo industrial a algumas centenas de metros. Rumor constante, batidas " +
      "periódicas distantes, um apito raro, metais que carregam e morrem no espaço.",
    room: { size: 0.95, brightness: 0.5, reflectivity: 0.35, decaySec: 2.6, enclosure: 0.0 },
    sources: [
      {
        id: "plant_rumble", kind: "bed",
        position: { x: -0.2, y: 0.85 },
        behaviour: { gainDb: -25, driftDepth: 0.3, driftRate: 0.02 },
      },
      {
        id: "compressor", kind: "bed",
        position: { x: 0.4, y: 0.75 },
        behaviour: { gainDb: -30, driftDepth: 0.35, driftRate: 0.035 },
      },
      {
        id: "hammer", kind: "interval",
        position: { x: -0.5, y: 0.72 },
        behaviour: {
          gainDb: -19.5, meanInterval: 2.6, intervalJitter: 0.55, probability: 0.45,
          clusterSize: 5, tailSec: 0.6,
        },
      },
      {
        id: "metal_impact", kind: "burst",
        position: { x: 0.62, y: 0.8 },
        behaviour: {
          gainDb: -15.5, meanInterval: 15, intervalJitter: 0.9, probability: 0.4,
          clusterSize: 1, tailSec: 3.0,
        },
      },
      {
        id: "whistle", kind: "burst",
        position: { x: 0.1, y: 0.9 },
        behaviour: {
          gainDb: -12.5, meanInterval: 34, intervalJitter: 0.85, probability: 0.3,
          clusterSize: 1, tailSec: 4.5,
        },
        relation: { suppressedBy: "plant_rumble" },
      },
    ],
  },
};

export const LIVING_ENVIRONMENT_IDS = Object.keys(LIVING_ENVIRONMENTS);

export function getLivingEnvironment(id) {
  const e = LIVING_ENVIRONMENTS[id];
  if (!e) {
    throw new RangeError(
      `Unknown living environment "${id}". Available: ${LIVING_ENVIRONMENT_IDS.join(", ")}`,
    );
  }
  return e;
}
