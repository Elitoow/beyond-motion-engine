/**
 * Motif generation and development.
 *
 * A motif is a short ordered cell of (degree, duration) pairs. Development
 * transforms that cell — transposition, inversion, retrograde, fragmentation,
 * augmentation — so a piece has an identity instead of wandering.
 */

import { degreeToSemitone } from "./theory.js";

/**
 * Generate a motif over a scale.
 * @returns {{steps: {degree: number, beats: number}[], span: number}}
 */
export function makeMotif(rng, scale, { length = 5, maxLeap = 2, restChance = 0.1 } = {}) {
  const steps = [];
  let degree = rng.int(0, scale.length - 1);
  let totalBeats = 0;
  for (let i = 0; i < length; i++) {
    steps.push({ degree, beats: rng.weighted([0.5, 1, 1.5, 2], [4, 3, 1, 1]) });
    totalBeats += steps[steps.length - 1].beats;
    if (i < length - 1) {
      // Stepwise motion dominates; leaps are occasional and bounded.
      const dir = rng.chance(0.55) ? 1 : -1;
      const leap = rng.chance(0.18) ? rng.int(2, maxLeap) : 1;
      degree += dir * leap;
      degree = Math.max(-3, Math.min(scale.length + 3, degree));
    }
  }
  return { steps, span: totalBeats };
}

/** Transpose every degree by n scale steps. */
export function transposeMotif(motif, n) {
  return {
    span: motif.span,
    steps: motif.steps.map((s) => ({ ...s, degree: s.degree + n })),
  };
}

/** Mirror around a pivot degree. */
export function invertMotif(motif, pivot = 0) {
  return {
    span: motif.span,
    steps: motif.steps.map((s) => ({ ...s, degree: pivot - (s.degree - pivot) })),
  };
}

/** Reverse order (rhythm reverses with it). */
export function retrogradeMotif(motif) {
  return { span: motif.span, steps: motif.steps.slice().reverse() };
}

/** Scale durations by a factor (2 = augmentation, 0.5 = diminution). */
export function scaleMotif(motif, factor) {
  const steps = motif.steps.map((s) => ({ ...s, beats: s.beats * factor }));
  return { span: steps.reduce((a, s) => a + s.beats, 0), steps };
}

/** Keep only the first n steps. */
export function fragmentMotif(motif, n) {
  const steps = motif.steps.slice(0, n);
  return { span: steps.reduce((a, s) => a + s.beats, 0), steps };
}

/**
 * Render a motif into absolute notes.
 * @param {object} motif
 * @param {number[]} scale semitone pattern
 * @param {number} rootPc tonic MIDI pitch class in register
 * @param {number} startBeat
 * @param {object} opts { beatsPerSecond, velocity, octave, velocityCurve }
 */
export function renderMotif(motif, scale, rootPc, startBeat, opts = {}) {
  const {
    beatDuration = 0.5, velocity = 0.65, octave = 0,
    velocityCurve = (i, n) => 0.85 + 0.15 * Math.sin((Math.PI * i) / Math.max(1, n - 1)),
  } = opts;

  const notes = [];
  let beat = startBeat;
  const n = motif.steps.length;
  motif.steps.forEach((step, i) => {
    const midi = rootPc + 12 * octave + degreeToSemitone(scale, step.degree);
    notes.push({
      time: beat * beatDuration,
      dur: step.beats * beatDuration * 0.92,
      midi,
      vel: Math.max(0.05, Math.min(1, velocity * velocityCurve(i, n))),
    });
    beat += step.beats;
  });
  return notes;
}

/**
 * Build a phrase by developing a motif: statement, sequence, inversion, return.
 * Returns absolute notes.
 */
export function developPhrase(rng, motif, scale, rootPc, startBeat, totalBeats, opts = {}) {
  const beatDuration = opts.beatDuration ?? 0.5;
  const velocity = opts.velocity ?? 0.65;
  const octave = opts.octave ?? 0;
  const notes = [];
  let beat = startBeat;
  let variant = 0;

  while (beat < startBeat + totalBeats) {
    let m = motif;
    const phase = variant % 4;
    if (phase === 1) m = transposeMotif(motif, rng.pick([-1, 1, 2]));
    else if (phase === 2) m = invertMotif(motif, 0);
    else if (phase === 3) m = fragmentMotif(motif, Math.max(2, motif.steps.length - 1));

    const available = startBeat + totalBeats - beat;
    if (available <= 0) break;

    const rendered = renderMotif(m, scale, rootPc, beat, {
      beatDuration, velocity: velocity * (0.9 + 0.1 * (phase === 0 ? 1 : 0.8)), octave,
    });

    for (const note of rendered) {
      if (note.time < (startBeat + totalBeats) * beatDuration) notes.push(note);
    }
    beat += m.span;
    variant++;
  }
  return notes;
}
