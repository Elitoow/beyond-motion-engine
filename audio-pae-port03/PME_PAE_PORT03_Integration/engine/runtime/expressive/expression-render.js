/**
 * Rendering expressions and motion into audio.
 *
 * Two rules govern everything here, and both come from the mission's own warnings.
 *
 * Rule 1 — an expression must be able to agree with the music. So every tonal
 * expression is transposed relative to a stated key, using the source's measured
 * fundamental, not its filename. An expression that clashes with the score is worse
 * than no expression.
 *
 * Rule 2 — stylisation happens by shaping a real source, never by substituting an
 * effect. A cartoon footstep is a real footstep, shortened and pitched; it is not a
 * "boing". This is what keeps the four styles sharing one infrastructure: only the
 * numbers change.
 */

import { AudioBuffer, dbToGain, clamp } from "../dsp/buffer.js";
import { pitchShift } from "../synth/instrument.js";
import { Rng, deriveSeed } from "../dsp/rng.js";
import { shapeForStyle } from "./expressions.js";

/**
 * MIDI note numbers for a pitch class name, so a key like "A minor" becomes a target.
 */
const PITCH_CLASS = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5,
  "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11,
};

/** Parse "A minor", "C", "F# major" into a tonic MIDI note in a usable octave. */
export function parseKey(key) {
  if (!key || typeof key !== "string") return null;
  const m = key.trim().match(/^([A-Ga-g](?:#|b)?)(?:\s*(minor|major|min|maj))?/);
  if (!m) return null;
  const pc = PITCH_CLASS[m[1][0].toUpperCase() + (m[1].slice(1) || "")];
  if (pc === undefined) return null;
  // Expression register: around A4, which sits above most ambience and below most
  // music, so an expression reads as a comment on the scene rather than as a note in it.
  return 57 + pc; // A3-based
}

/**
 * Render one expression.
 *
 * @param {object} opts
 * @param {object} opts.expr        an entry from EXPRESSIONS
 * @param {object} opts.source      { audio: AudioBuffer, f0Hz: number|null }
 * @param {number} opts.sampleRate
 * @param {number} opts.exaggeration  0..1, from the audio style
 * @param {number|null} opts.keyMidi  tonic, if the expression should sit in key
 * @param {number} opts.seed
 */
export function renderExpression({
  expr, source, sampleRate, exaggeration = 0.25, keyMidi = null, seed = 0,
}) {
  const shaped = shapeForStyle(expr, exaggeration);
  const rng = new Rng(deriveSeed(seed, `expr:${expr.intent}`));

  // Where the first note should sit. If a key is stated and the source is tonal, the
  // expression is placed in that key; otherwise it stays at its own pitch.
  let baseSemitones = 0;
  if (keyMidi !== null && source.f0Hz) {
    const sourceMidi = 69 + 12 * Math.log2(source.f0Hz / 440);
    // Place the expression's root in the key, near the source's own register so the
    // transposition stays small and the source keeps its character.
    const octave = Math.floor((sourceMidi - keyMidi) / 12);
    const target = keyMidi + 12 * octave;
    baseSemitones = target - sourceMidi;
  }

  const notes = [];
  let cursor = 0;
  for (let i = 0; i < shaped.intervals.length; i++) {
    const semis = baseSemitones + shaped.intervals[i] + (rng.float(-1, 1) * shaped.detuneCents) / 100;
    const ratio = Math.pow(2, semis / 12);
    const noteLen = Math.min(
      source.audio.duration,
      shaped.decaySec + shaped.attackSec,
    );
    notes.push({ atSec: cursor, ratio, noteLen });
    cursor += shaped.intervalSec || noteLen * 0.7;
  }

  const totalSec = notes[notes.length - 1].atSec + notes[notes.length - 1].noteLen + 0.05;
  const n = Math.max(1, Math.round(totalSec * sampleRate));
  const out = new AudioBuffer(2, n, sampleRate);

  for (const note of notes) {
    // Pitch by resampling the source, which preserves the character of a short
    // gesture better than a phase vocoder would. The engine already had this
    // function; using it rather than a second implementation means one behaviour to
    // test.
    const semitones = 12 * Math.log2(note.ratio);
    const shifted = pitchShift(source.audio, semitones);
    const len = Math.min(
      shifted.length,
      Math.round(note.noteLen * sampleRate),
    );

    const start = Math.round(note.atSec * sampleRate);
    const attack = Math.max(8, Math.round(shaped.attackSec * sampleRate));
    const release = Math.max(32, Math.round((shaped.decaySec * 0.85) * sampleRate));

    for (let c = 0; c < 2; c++) {
      const src = shifted.channels[Math.min(c, shifted.numberOfChannels - 1)];
      const dst = out.channels[c];
      for (let i = 0; i < len && start + i < n; i++) {
        // Attack and decay as an explicit envelope, so the gesture reads as one
        // deliberate shape rather than as a clipped recording.
        let env = 1;
        if (i < attack) env = i / attack;
        else if (i > len - release) env = Math.max(0, (len - i) / release);
        dst[start + i] += src[i] * env;
      }
    }
  }

  out.scale(dbToGain(shaped.gainDb));
  return {
    audio: out,
    meta: {
      intent: expr.intent,
      notes: notes.length,
      intervals: shaped.intervals,
      baseSemitones: Number(baseSemitones.toFixed(2)),
      exaggeration,
      durationSec: Number((out.length / sampleRate).toFixed(3)),
    },
  };
}

/**
 * Render one motion gesture.
 *
 * Motion is foley, not expression: it is the sound of the action itself, and it obeys
 * the style's foley parameters rather than the expression parameters. A cartoon
 * footstep and a natural footstep are the same recording at different numbers.
 */
export function renderMotion({
  sound, params, sampleRate, style, seed = 0,
}) {
  const rng = new Rng(deriveSeed(seed, `motion:${sound.id}`));
  const src = sound.audio;

  // Style may shift the whole foley layer, and may also jitter each instance so a
  // repeated footstep is not literally the same waveform every time.
  const styleShiftCents = style?.params?.foleyPitchShiftCents ?? 0;
  const jitterCents = style?.params?.foleyPitchJitterCents ?? 0;

  const semis = params.pitchSemitones
    + (styleShiftCents + rng.float(-jitterCents, jitterCents)) / 100;

  const shifted = pitchShift(src, semis);
  const wantLen = Math.min(
    shifted.length,
    Math.round(params.playDurationSec * sampleRate),
  );

  const out = new AudioBuffer(2, Math.max(1, wantLen), sampleRate);
  for (let c = 0; c < 2; c++) {
    const s = shifted.channels[Math.min(c, shifted.numberOfChannels - 1)];
    out.channels[c].set(s.subarray(0, wantLen));
  }

  // A short fade at both ends so a truncated recording does not click, which is
  // audible on every single footstep otherwise.
  const fade = Math.min(Math.round(0.004 * sampleRate), Math.floor(out.length / 4));
  for (let c = 0; c < 2; c++) {
    const ch = out.channels[c];
    for (let i = 0; i < fade; i++) {
      ch[i] *= i / fade;
      ch[ch.length - 1 - i] *= i / fade;
    }
  }

  const foleyGain = style?.params?.foleyGainDb ?? -6;
  out.scale(dbToGain(params.gainDb + foleyGain));

  return {
    audio: out,
    meta: {
      soundId: sound.id,
      gestureSemitones: params.pitchSemitones,
      appliedSemitones: Number(semis.toFixed(2)),
      durationSec: Number((out.length / sampleRate).toFixed(4)),
    },
  };
}
