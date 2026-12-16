/**
 * Musical profiles.
 *
 * Each profile is a description of *how* to compose, not a fixed track. They
 * share the same composer, theory helpers, instruments and humaniser; they
 * differ in mode, harmony, rhythm, register, density and dynamics. Adding a
 * fifth profile is a data change, not a code change.
 */

export const PROFILES = {
  nostalgic: {
    id: "nostalgic",
    description: "Warm, remembered, unresolved tenderness. Major with lifted fourths.",
    scale: "lydian",
    tempo: { min: 62, max: 76, default: 68 },
    progression: [
      { degree: 0, quality: 3, beats: 4 },   // I
      { degree: 4, quality: 3, beats: 4 },   // V
      { degree: 5, quality: 3, beats: 4 },   // vi
      { degree: 3, quality: 3, beats: 4 },   // IV
    ],
    chordBeats: 4,
    density: 0.6,
    melody: { octave: 1, velocity: 0.62, restChance: 0.18, phraseBeats: 16 },
    harmony: { octave: 0, velocity: 0.36, style: "sustain" },
    bass: { octave: -1, velocity: 0.45, style: "root" },
    pad: { enabled: true, velocity: 0.18, octave: 0 },
    registerCenter: 62,
    reverb: 0.42,
    dynamics: { start: 0.55, peak: 0.72, end: 0.5 },
    instruments: { melody: "inst_piano", harmony: "inst_piano", bass: "inst_piano", pad: "inst_harp" },
    bell: { enabled: true, chance: 0.22 },
  },

  melancholic: {
    id: "melancholic",
    description: "Slow, downward, minor. Space between notes carries the weight.",
    scale: "natural_minor",
    tempo: { min: 52, max: 66, default: 58 },
    progression: [
      { degree: 0, quality: 3, beats: 4 },   // i
      { degree: 5, quality: 3, beats: 4 },   // VI
      { degree: 2, quality: 3, beats: 4 },   // III
      { degree: 6, quality: 3, beats: 4 },   // VII
    ],
    chordBeats: 4,
    density: 0.42,
    melody: { octave: 1, velocity: 0.55, restChance: 0.34, phraseBeats: 16 },
    harmony: { octave: 0, velocity: 0.32, style: "sustain" },
    bass: { octave: -1, velocity: 0.42, style: "root" },
    pad: { enabled: true, velocity: 0.15, octave: 0 },
    registerCenter: 57,
    reverb: 0.5,
    dynamics: { start: 0.42, peak: 0.64, end: 0.38 },
    instruments: { melody: "inst_cello", harmony: "inst_piano", bass: "inst_cello", pad: "inst_violin_arco" },
    bell: { enabled: false, chance: 0 },
  },

  suspense: {
    id: "suspense",
    description: "Low, unstable, unresolved. A held breath with a pulse under it.",
    scale: "phrygian",
    tempo: { min: 48, max: 62, default: 54 },
    progression: [
      { degree: 0, quality: 3, beats: 8 },   // i (long)
      { degree: 1, quality: 3, beats: 4 },   // bII
      { degree: 0, quality: 3, beats: 4 },
      { degree: 6, quality: 3, beats: 4 },   // VII
    ],
    chordBeats: 4,
    density: 0.3,
    melody: { octave: 0, velocity: 0.45, restChance: 0.5, phraseBeats: 16 },
    harmony: { octave: 0, velocity: 0.22, style: "tremolo" },
    bass: { octave: -1, velocity: 0.55, style: "drone" },
    pad: { enabled: true, velocity: 0.2, octave: -1 },
    registerCenter: 48,
    reverb: 0.56,
    dynamics: { start: 0.3, peak: 0.7, end: 0.34 },
    instruments: { melody: "inst_cello", harmony: "inst_cello", bass: "inst_cello", pad: "inst_violin_arco" },
    bell: { enabled: false, chance: 0 },
    pulse: { enabled: true, beatInterval: 2, velocity: 0.22, pitch: 33 },
  },

  wonder: {
    id: "wonder",
    description: "Open, bright, ascending. Wide voicings that leave room to breathe.",
    scale: "lydian",
    tempo: { min: 66, max: 84, default: 74 },
    progression: [
      { degree: 0, quality: 4, beats: 4 },   // Imaj7
      { degree: 4, quality: 4, beats: 4 },   // Vmaj7
      { degree: 1, quality: 3, beats: 4 },   // ii
      { degree: 5, quality: 4, beats: 4 },   // vimaj7
    ],
    chordBeats: 4,
    density: 0.68,
    melody: { octave: 1, velocity: 0.6, restChance: 0.22, phraseBeats: 16 },
    harmony: { octave: 0, velocity: 0.34, style: "arpeggio" },
    bass: { octave: -1, velocity: 0.42, style: "root" },
    pad: { enabled: true, velocity: 0.2, octave: 0 },
    registerCenter: 67,
    reverb: 0.46,
    dynamics: { start: 0.45, peak: 0.8, end: 0.6 },
    instruments: { melody: "inst_harp", harmony: "inst_harp", bass: "inst_piano", pad: "inst_flute" },
    bell: { enabled: true, chance: 0.3 },
  },
};

export function getProfile(name) {
  const p = PROFILES[name];
  if (!p) {
    throw new RangeError(`Unknown music style "${name}". Available: ${Object.keys(PROFILES).join(", ")}`);
  }
  return p;
}

export const STYLE_NAMES = Object.keys(PROFILES);
