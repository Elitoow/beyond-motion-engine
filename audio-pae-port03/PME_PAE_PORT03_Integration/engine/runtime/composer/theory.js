/**
 * Music theory primitives.
 *
 * Everything is expressed in MIDI note numbers and beat positions so the
 * composer can be reasoned about without touching audio. Pitch-class arithmetic
 * is kept separate from register, because voicing and voice leading both depend
 * on that distinction.
 */

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Scale degree patterns in semitones from the tonic. */
export const SCALES = {
  major:            [0, 2, 4, 5, 7, 9, 11],
  natural_minor:    [0, 2, 3, 5, 7, 8, 10],
  harmonic_minor:   [0, 2, 3, 5, 7, 8, 11],
  dorian:           [0, 2, 3, 5, 7, 9, 10],
  phrygian:         [0, 1, 3, 5, 7, 8, 10],
  lydian:           [0, 2, 4, 6, 7, 9, 11],
  mixolydian:       [0, 2, 4, 5, 7, 9, 10],
  locrian:          [0, 1, 3, 5, 6, 8, 10],
  major_pentatonic: [0, 2, 4, 7, 9],
  minor_pentatonic: [0, 3, 5, 7, 10],
};

/** Chord qualities as semitone stacks from the chord root. */
export const CHORDS = {
  maj:      [0, 4, 7],
  min:      [0, 3, 7],
  dim:      [0, 3, 6],
  aug:      [0, 4, 8],
  sus2:     [0, 2, 7],
  sus4:     [0, 5, 7],
  maj7:     [0, 4, 7, 11],
  min7:     [0, 3, 7, 10],
  dom7:     [0, 4, 7, 10],
  m7b5:     [0, 3, 6, 10],
  maj9:     [0, 4, 7, 11, 14],
  min9:     [0, 3, 7, 10, 14],
  add9:     [0, 4, 7, 14],
};

export function parseKey(text) {
  // Accepts "A minor", "F# major", "D dorian", or bare "C".
  if (!text || typeof text !== "string") return { root: 57, mode: "natural_minor" }; // A3
  const m = text.trim().match(/^([A-Ga-g])([#b]?)\s*([A-Za-z_ ]*)$/);
  if (!m) return { root: 57, mode: "natural_minor" };
  const letter = m[1].toUpperCase();
  const accidental = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
  const pc = (NOTE_NAMES.indexOf(letter) + accidental + 12) % 12;
  const modeText = m[3].trim().toLowerCase().replace(/\s+/g, "_");
  const mode = SCALES[modeText] ? modeText
    : modeText === "minor" ? "natural_minor"
    : modeText === "major" || modeText === "" ? (modeText === "major" ? "major" : "natural_minor")
    : "natural_minor";
  // Keep the root in a comfortable octave (C3..B3).
  return { root: 48 + pc, mode };
}

/** Degree (0-based, may exceed the scale length) to semitones above tonic. */
export function degreeToSemitone(scale, degree) {
  const n = scale.length;
  const oct = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return scale[idx] + 12 * oct;
}

/** Build a chord from scale degrees (0-based). */
export function chordFromDegrees(scale, rootPc, degree, size = 3) {
  const semis = [];
  for (let i = 0; i < size; i++) {
    semis.push(rootPc + degreeToSemitone(scale, degree + 2 * i));
  }
  return semis;
}

/**
 * Name a chord's quality from its semitone intervals, so generated harmony can
 * be reported in musical terms rather than raw integers.
 */
export function chordQuality(intervals) {
  const rel = intervals.map((v) => ((v - intervals[0]) % 12 + 12) % 12).sort((a, b) => a - b).join(",");
  const table = {
    "0,4,7": "maj", "0,3,7": "min", "0,3,6": "dim", "0,4,8": "aug",
    "0,2,7": "sus2", "0,5,7": "sus4",
    "0,4,7,11": "maj7", "0,3,7,10": "min7", "0,4,7,10": "dom7", "0,3,6,10": "m7b5",
    "0,2,4,7": "add9", "0,4,7,11,2": "maj9", "0,3,7,10,2": "min9",
  };
  return table[rel] || "maj";
}

export function noteNameToMidi(text) {
  const m = String(text).trim().match(/^([A-G])([#b]?)(-?\d)$/);
  if (!m) return null;
  const pc = (NOTE_NAMES.indexOf(m[1]) + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12;
  return 12 * (parseInt(m[3], 10) + 1) + pc;
}

export function midiToName(midi) {
  const m = Math.round(midi);
  return `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/**
 * Voice a chord in a target register with a maximum span.
 * Returns MIDI notes sorted low to high.
 */
export function voiceChord(pitchClasses, { center = 60, span = 24, count = 4 } = {}) {
  const notes = [];
  for (const pc of pitchClasses) {
    // pick the octave that lands closest to the centre
    let best = pc;
    let bestDist = Infinity;
    for (let oct = 0; oct < 11; oct++) {
      const candidate = pc + 12 * oct;
      const d = Math.abs(candidate - center);
      if (d < bestDist) {
        bestDist = d;
        best = candidate;
      }
    }
    notes.push(best);
  }
  notes.sort((a, b) => a - b);
  // Ensure the requested note count by doubling the lowest note up an octave.
  while (notes.length < count) notes.push(notes[notes.length - notes.length] + 12);
  // Constrain span by folding the outermost voices inward.
  while (notes[notes.length - 1] - notes[0] > span) {
    if (notes[notes.length - 1] - center > center - notes[0]) {
      notes[notes.length - 1] -= 12;
    } else {
      notes[0] += 12;
    }
    notes.sort((a, b) => a - b);
  }
  return notes;
}

/**
 * Voice leading: given the previous chord voicing, choose octave placements for
 * the next chord that minimise total motion. This is the difference between a
 * progression that breathes and one that jumps around.
 */
export function voiceLead(previous, pitchClasses, { center = 60, span = 26 } = {}) {
  if (!previous || previous.length === 0) return voiceChord(pitchClasses, { center, span, count: pitchClasses.length });
  const notes = [];
  for (const pc of pitchClasses) {
    let best = null;
    let bestCost = Infinity;
    for (let oct = -1; oct < 10; oct++) {
      const cand = pc + 12 * oct;
      if (cand < 33 || cand > 96) continue;
      // cost = distance to the nearest previous voice, plus a pull toward centre
      let nearest = Infinity;
      for (const p of previous) nearest = Math.min(nearest, Math.abs(cand - p));
      const cost = nearest + 0.15 * Math.abs(cand - center);
      if (cost < bestCost) {
        bestCost = cost;
        best = cand;
      }
    }
    if (best !== null) notes.push(best);
  }
  notes.sort((a, b) => a - b);
  while (notes.length && notes[notes.length - 1] - notes[0] > span) {
    notes[notes.length - 1] -= 12;
    notes.sort((a, b) => a - b);
  }
  return notes;
}

/**
 * Tension score for a chord, used by the composer to decide where to resolve.
 * Rough but useful: dissonant intervals and added sevenths raise it.
 */
export function chordTension(notes) {
  let tension = 0;
  for (let i = 0; i < notes.length; i++) {
    for (let j = i + 1; j < notes.length; j++) {
      const interval = Math.abs(notes[j] - notes[i]) % 12;
      if (interval === 1 || interval === 11) tension += 2.0;
      else if (interval === 6) tension += 1.2;
      else if (interval === 2 || interval === 10) tension += 0.5;
      else if (interval === 5 || interval === 7) tension -= 0.1;
    }
  }
  return tension;
}

/** Quantise a beat position to the nearest subdivision. */
export function quantize(beat, subdivision = 0.25) {
  return Math.round(beat / subdivision) * subdivision;
}

/** Swing a pair of eighth notes by an amount (0 = straight). */
export function swingOffset(beat, amount = 0) {
  const frac = beat % 1;
  return frac > 0.25 && frac < 0.75 ? amount * 0.5 : 0;
}
