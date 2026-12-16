/**
 * Composer: profile + key + tempo + duration -> musical note events.
 *
 * The output is deliberately instrument-agnostic event data. The renderer maps
 * each part to a real sampled instrument; the composer never touches audio.
 *
 * Structure it aims for (the things that make generated music listenable):
 *   - a harmonic progression with voice leading, not random chords
 *   - a motif that is stated, developed and returned to
 *   - bass that anchors, harmony that supports, melody that speaks
 *   - rests, so phrases breathe
 *   - an intensity arc mapped to velocity and density
 */

import { Rng } from "../dsp/rng.js";
import {
  SCALES, CHORDS, parseKey, degreeToSemitone, voiceLead, chordTension, midiToName,
} from "./theory.js";
import { makeMotif, developPhrase } from "./motif.js";
import { Humanizer } from "./humanize.js";
import { getProfile } from "./profiles.js";

const BEATS_PER_BAR = 4;

/** Map a 0..1 intensity to a tempo inside the profile's range. */
function tempoFor(profile, intensity) {
  const { min, max, default: d } = profile.tempo;
  return Math.round(d ?? (min + max) / 2);
}

/** Dynamic arc: rises to a peak then settles. Used for velocity scaling. */
function arc(t, { start, peak, end }) {
  const x = Math.max(0, Math.min(1, t));
  if (x < 0.65) {
    const k = x / 0.65;
    return start + (peak - start) * Math.sin((k * Math.PI) / 2);
  }
  const k = (x - 0.65) / 0.35;
  return peak + (end - peak) * (k * k * (3 - 2 * k));
}

/**
 * Expand the profile progression to cover the piece, with occasional variation.
 */
function buildProgression(rng, profile, totalBeats) {
  const out = [];
  let beat = 0;
  let i = 0;
  while (beat < totalBeats) {
    const base = profile.progression[i % profile.progression.length];
    // On the last pass through the cycle, prefer a cadence back to the tonic.
    const isCycleEnd = i % profile.progression.length === profile.progression.length - 1;
    let entry = { ...base };
    if (isCycleEnd && rng.chance(0.35) && i > 0) {
      // secondary dominant-ish motion: raise the fifth by a semitone
      entry = { ...base, degree: base.degree, quality: base.quality, borrowed: "+1" };
    }
    out.push({ ...entry, startBeat: beat, endBeat: beat + entry.beats });
    beat += entry.beats;
    i++;
  }
  return out;
}

/** Turn a progression entry into concrete pitch classes. */
function chordPitchClasses(scale, rootPc, entry) {
  const root = (rootPc + degreeToSemitone(scale, entry.degree)) % 12;
  const quality = Object.keys(CHORDS).find((k) =>
    CHORDS[k].length === entry.quality) || "maj";
  // Derive the triad from the scale, then extend if the profile asked for 4+ notes.
  const pcs = [root];
  for (let k = 1; k < entry.quality; k++) {
    pcs.push((rootPc + degreeToSemitone(scale, entry.degree + 2 * k)) % 12);
  }
  return pcs;
}

/**
 * Compose a piece.
 * @param {object} opts
 * @param {string} opts.style profile id
 * @param {string} opts.key   e.g. "A minor"
 * @param {number} opts.duration seconds
 * @param {number} opts.intensity 0..1
 * @param {number} opts.seed
 * @param {string} [opts.instrumentOverride]
 * @returns {{tracks: object[], meta: object}}
 */
export function compose({
  style = "nostalgic", key = "A minor", duration = 20, intensity = 0.5, seed = 0,
  instrumentOverride = null,
} = {}) {
  const profile = getProfile(style);
  const rng = new Rng(seed);
  const humanizer = new Humanizer(rng.fork("humanize"), {
    timingMs: 9 - intensity * 3,
    velocity: 0.09,
    articulation: 0.07,
  });

  const { root: rootPc, mode } = parseKey(key);
  const scaleName = profile.scale || mode;
  const scale = SCALES[scaleName];
  const tempo = tempoFor(profile, intensity);
  const beatDuration = 60 / tempo;
  const totalBeats = Math.max(4, Math.floor(duration / beatDuration));

  const progression = buildProgression(rng, profile, totalBeats);

  const tracks = [];
  const meta = {
    style, key, tempo, scale: scaleName, beats: totalBeats,
    progression: [], instrument: instrumentOverride || profile.instruments.melody,
  };

  // ---------------- harmony ----------------
  const harmonyNotes = [];
  let prevVoicing = null;
  for (const entry of progression) {
    const pcs = chordPitchClasses(scale, rootPc, entry);
    const voicing = voiceLead(prevVoicing, pcs, {
      center: profile.registerCenter,
      span: profile.harmony.style === "arpeggio" ? 30 : 26,
    });
    prevVoicing = voicing;
    meta.progression.push({
      beat: entry.startBeat,
      chord: pcs.map((pc) => midiToName(pc + 60)).join(" "),
      notes: voicing.map(midiToName),
      tension: Number(chordTension(voicing).toFixed(2)),
    });

    const t = entry.startBeat / totalBeats;
    const dyn = arc(t, profile.dynamics) * (0.75 + 0.25 * intensity);
    const beats = entry.endBeat - entry.startBeat;

    if (profile.harmony.style === "arpeggio") {
      // Broken chord: low-to-high-to-low, one note per eighth.
      const pattern = [...voicing, ...voicing.slice(1, -1).reverse()];
      let b = 0;
      let k = 0;
      while (b < beats) {
        const midi = pattern[k % pattern.length];
        harmonyNotes.push({
          time: (entry.startBeat + b) * beatDuration,
          dur: beatDuration * 0.95,
          midi,
          vel: profile.harmony.velocity * dyn * (0.7 + 0.3 * (k === 0 ? 1 : 0.6)),
          role: "pad",
        });
        b += 0.5;
        k++;
      }
    } else if (profile.harmony.style === "tremolo") {
      // Repeated soft pulses on the chord, low velocity, never accented.
      let b = 0;
      while (b < beats) {
        for (const midi of voicing) {
          harmonyNotes.push({
            time: (entry.startBeat + b) * beatDuration,
            dur: beatDuration * 0.28,
            midi,
            vel: profile.harmony.velocity * dyn * (0.8 + 0.2 * rng.float(-1, 1)),
            role: "inner",
          });
        }
        b += 0.5;
      }
    } else {
      // Sustained chord, retriggered per bar for natural decay.
      for (let bar = 0; bar < beats; bar += BEATS_PER_BAR) {
        const barLen = Math.min(BEATS_PER_BAR, beats - bar);
        for (const midi of voicing) {
          harmonyNotes.push({
            time: (entry.startBeat + bar) * beatDuration,
            dur: barLen * beatDuration * 0.98,
            midi,
            vel: profile.harmony.velocity * dyn,
            role: "inner",
          });
        }
      }
    }
  }

  // ---------------- bass ----------------
  const bassNotes = [];
  for (const entry of progression) {
    const beats = entry.endBeat - entry.startBeat;
    const t = entry.startBeat / totalBeats;
    const dyn = arc(t, profile.dynamics);
    const rootNote = rootPc - 12 + degreeToSemitone(scale, entry.degree);
    if (profile.bass.style === "drone") {
      // One long note per chord — the suspense pedal point.
      bassNotes.push({
        time: entry.startBeat * beatDuration,
        dur: beats * beatDuration * 0.99,
        midi: rootNote,
        vel: profile.bass.velocity * dyn,
        role: "bass",
      });
    } else {
      for (let b = 0; b < beats; b += 2) {
        const len = Math.min(2, beats - b);
        bassNotes.push({
          time: (entry.startBeat + b) * beatDuration,
          dur: len * beatDuration * 0.9,
          midi: rootNote,
          vel: profile.bass.velocity * dyn * (b === 0 ? 1 : 0.85),
          role: "bass",
        });
      }
    }
  }

  // ---------------- melody ----------------
  const melodyNotes = [];
  const motif = makeMotif(rng.fork("motif"), scale, {
    length: 5,
    maxLeap: 2,
  });
  const phraseBeats = profile.melody.phraseBeats;
  const melodyRegister = rootPc + 12 * profile.melody.octave;

  for (let phraseStart = 0; phraseStart < totalBeats; phraseStart += phraseBeats) {
    const len = Math.min(phraseBeats, totalBeats - phraseStart);
    const t = phraseStart / totalBeats;
    const dyn = arc(t, profile.dynamics);
    // Rest after the phrase sometimes, so the music breathes.
    if (phraseStart > 0 && rng.chance(profile.melody.restChance)) {
      continue;
    }
    const notes = developPhrase(
      rng.fork(`phrase${phraseStart}`), motif, scale, melodyRegister, phraseStart, len,
      { beatDuration, velocity: profile.melody.velocity * dyn, octave: 0 },
    );
    for (const n of notes) {
      if (n.time >= duration) continue;
      melodyNotes.push({ ...n, role: "melody", dur: Math.min(n.dur, duration - n.time) });
    }
  }

  // ---------------- ornaments ----------------
  const bellNotes = [];
  if (profile.bell && profile.bell.enabled) {
    for (const entry of progression) {
      if (!rng.chance(profile.bell.chance * (0.5 + intensity))) continue;
      const pcs = chordPitchClasses(scale, rootPc, entry);
      const midi = pcs[rng.int(0, pcs.length - 1)] + 24 + 12;
      if (midi > 96) continue;
      bellNotes.push({
        time: (entry.startBeat + 0.5) * beatDuration,
        dur: beatDuration * 1.5,
        midi,
        vel: 0.16 + 0.1 * intensity,
        role: "melody",
      });
    }
  }

  // ---------------- humanise ----------------
  const humanized = (notes, roleOf) => humanizer.applyAll(notes, roleOf).filter((n) => n.time < duration && n.midi >= 12 && n.midi <= 108);

  const inst = (part) => instrumentOverride || profile.instruments[part];

  tracks.push({
    id: "harmony",
    part: "harmony",
    bus: "music",
    instrument: inst("harmony"),
    pan: -0.12,
    reverb: profile.reverb,
    gainDb: -3,
    notes: humanized(harmonyNotes, (n) => n.role || "inner"),
  });
  tracks.push({
    id: "bass",
    part: "bass",
    bus: "music",
    instrument: inst("bass"),
    pan: 0,
    reverb: profile.reverb * 0.7,
    gainDb: -4,
    notes: humanized(bassNotes, () => "bass"),
  });
  tracks.push({
    id: "melody",
    part: "melody",
    bus: "music",
    instrument: inst("melody"),
    pan: 0.1,
    reverb: profile.reverb,
    gainDb: -1.5,
    notes: humanized(melodyNotes, () => "melody"),
  });
  if (bellNotes.length) {
    tracks.push({
      id: "bells",
      part: "bell",
      bus: "music",
      instrument: "inst_percussion",
      pan: 0.3,
      reverb: profile.reverb * 1.3,
      gainDb: -8,
      notes: humanized(bellNotes, () => "melody"),
    });
  }

  // A pulse layer for suspense keeps time without a drum kit.
  if (profile.pulse && profile.pulse.enabled) {
    const pulses = [];
    for (let b = 0; b < totalBeats; b += profile.pulse.beatInterval) {
      pulses.push({
        time: b * beatDuration,
        dur: beatDuration * 0.4,
        midi: profile.pulse.pitch,
        vel: profile.pulse.velocity * arc(b / totalBeats, profile.dynamics),
        role: "bass",
      });
    }
    tracks.push({
      id: "pulse", part: "pulse", bus: "music", instrument: "inst_percussion",
      pan: 0, reverb: profile.reverb * 0.4, gainDb: -12,
      notes: humanized(pulses, () => "bass"),
    });
  }

  meta.noteCount = tracks.reduce((a, t) => a + t.notes.length, 0);
  meta.trackCount = tracks.length;
  return { tracks, meta };
}
