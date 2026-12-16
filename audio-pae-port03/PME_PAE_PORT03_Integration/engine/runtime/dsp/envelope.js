/**
 * Envelopes and gain shapes.
 *
 * Every envelope is evaluated as a function of normalized time so it can be
 * applied to notes, swells, ducks, and crossfades with the same code.
 */

export function linAttack(t, attack) {
  return t < attack ? t / attack : 1;
}

/**
 * ADSR evaluated at time t (seconds) for a note of total length `duration`.
 * Release begins at duration - release.
 */
export function adsr(t, { attack = 0.01, decay = 0.1, sustain = 0.7, release = 0.2, duration = 1 } = {}) {
  const relStart = Math.max(attack + decay, duration - release);
  if (t < 0) return 0;
  if (t < attack) return attack > 0 ? t / attack : 1;
  if (t < attack + decay) {
    const k = decay > 0 ? (t - attack) / decay : 1;
    return 1 - (1 - sustain) * k;
  }
  if (t < relStart) return sustain;
  if (t < relStart + release) {
    const k = (t - relStart) / release;
    return sustain * (1 - k);
  }
  return 0;
}

/** Percussive shape: instant attack, exponential decay. */
export function percussive(t, decay = 0.3, attack = 0.002) {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / Math.max(1e-4, decay));
}

/** Smooth bell-like shape. */
export function bell(t, duration, ) {
  const k = Math.max(0, Math.min(1, t / Math.max(1e-6, duration)));
  return Math.pow(Math.sin(Math.PI * k), 1.5);
}

/** Raised-cosine swell: zero at 0 and 1, peak at 0.5. */
export function swell(t, duration) {
  const k = Math.max(0, Math.min(1, t / Math.max(1e-6, duration)));
  return 0.5 - 0.5 * Math.cos(Math.PI * 2 * k);
}

/** Attack-decay with optional hold, no release tail. */
export function ad(t, attack = 0.01, decay = 0.3) {
  if (t < 0) return 0;
  if (t < attack) return attack > 0 ? t / attack : 1;
  return Math.exp(-(t - attack) / Math.max(1e-4, decay));
}

/** Shape a whole channel in place with a function of normalized time. */
export function applyEnvelope(data, shape, start = 0, end = data.length) {
  const n = end - start;
  if (n <= 0) return data;
  for (let i = 0; i < n; i++) {
    data[start + i] *= shape(i / n);
  }
  return data;
}

/** Equal-power crossfade weights. */
export function crossfadeGains(t, fadeLen) {
  const k = Math.max(0, Math.min(1, t / Math.max(1e-6, fadeLen)));
  return [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)];
}

/** Apply a raised-cosine fade in/out to a buffer region in place. */
export function applyFades(data, sampleRate, fadeIn = 0.01, fadeOut = 0.01, start = 0, end = data.length) {
  const n = end - start;
  if (n <= 0) return data;
  const fi = Math.min(n, Math.round(fadeIn * sampleRate));
  const fo = Math.min(n, Math.round(fadeOut * sampleRate));
  for (let i = 0; i < fi; i++) {
    const k = fi > 1 ? 0.5 - 0.5 * Math.cos((Math.PI * i) / (fi - 1)) : 1;
    data[start + i] *= k;
  }
  for (let i = 0; i < fo; i++) {
    const k = fo > 1 ? 0.5 - 0.5 * Math.cos((Math.PI * i) / (fo - 1)) : 1;
    data[end - 1 - i] *= k;
  }
  return data;
}
