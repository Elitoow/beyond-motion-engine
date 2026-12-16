/**
 * Audiovisual integration layer.
 *
 * The clock is fixed and non-negotiable:
 *
 *   24 fps  ·  48 000 Hz  ·  2 000 samples per frame  ·  absolute sample indices
 *
 * Every event carries an absolute sample index, never a time relative to a shot. That is
 * the whole point: a camera cut is a visual event, and audio that restarts on a cut is
 * audio that does not belong to the same timeline as the picture.
 *
 * So this renders ONE continuous audio pass for the whole sequence. Shots are metadata.
 * The mixer never sees them.
 *
 * Three classes of event, kept apart on purpose:
 *
 *   editorial   a cut, a transition, a title. NEVER produces sound by itself. It is
 *               recorded so the engine can show it was seen and deliberately not sounded.
 *   authorized  a sound the director asked for: a door, a cue, a sting.
 *   contact     a physical contact the motion engine actually detected: a foot, a body
 *               landing, an object struck.
 *
 * Collapsing those three into "events" is how a cut ends up with a whoosh nobody asked
 * for, and how a footstep gets invented on a frame where nothing touched anything.
 */

export const FPS = 24;
export const SAMPLE_RATE = 48000;
export const SAMPLES_PER_FRAME = SAMPLE_RATE / FPS; // 2000, exact

export const EVENT_CLASSES = Object.freeze({
  EDITORIAL: "editorial",
  AUTHORIZED: "authorized",
  CONTACT: "contact",
});

/** Classes that may produce sound. Editorial never does. */
export const SOUNDING_CLASSES = new Set([EVENT_CLASSES.AUTHORIZED, EVENT_CLASSES.CONTACT]);

export function frameToSample(frame) {
  if (!Number.isInteger(frame)) throw new TypeError(`frame must be an integer, got ${frame}`);
  if (frame < 0) throw new RangeError(`frame must be >= 0, got ${frame}`);
  return frame * SAMPLES_PER_FRAME;
}

export function sampleToFrame(sample) {
  if (!Number.isInteger(sample)) throw new TypeError(`sample must be an integer, got ${sample}`);
  if (sample % SAMPLES_PER_FRAME !== 0) {
    throw new RangeError(
      `sample ${sample} is not on a frame boundary; ${SAMPLES_PER_FRAME} samples per frame`);
  }
  return sample / SAMPLES_PER_FRAME;
}

/** Exact duration validation: an audiovisual sequence must not be "about" the right length. */
export function samplesForFrames(frames) {
  return frames * SAMPLES_PER_FRAME;
}

/**
 * Partition a declared event list by class.
 *
 * Returns the sounding events and the ignored editorial ones, both with absolute samples,
 * so a caller can print what it skipped and why.
 */
export function classifyEvents(events, { frames }) {
  const sounding = [];
  const editorial = [];
  const problems = [];

  for (const [i, ev] of events.entries()) {
    const where = `event[${i}]${ev.label ? ` "${ev.label}"` : ""}`;
    const cls = ev.class;

    if (!Object.values(EVENT_CLASSES).includes(cls)) {
      problems.push(`${where}: class ${JSON.stringify(cls)} is not one of ` +
        `${Object.values(EVENT_CLASSES).join(", ")}`);
      continue;
    }

    const frame = ev.frame;
    if (!Number.isInteger(frame)) {
      problems.push(`${where}: frame must be an integer, got ${JSON.stringify(frame)}`);
      continue;
    }
    if (frame < 0 || frame >= frames) {
      problems.push(`${where}: frame ${frame} is outside 0..${frames - 1}`);
      continue;
    }

    const entry = { ...ev, atSample: frameToSample(frame) };

    if (!SOUNDING_CLASSES.has(cls)) {
      editorial.push(entry);
      continue;
    }
    sounding.push(entry);
  }

  return { sounding, editorial, problems };
}

/**
 * Render one continuous audiovisual bed.
 *
 * `music` is produced by a single call over the whole duration, so a cut in the middle
 * cannot restart it, duck it, or re-attack it. That is enforced by construction: there is
 * one music buffer and one call.
 */
export function renderSequence(engine, sequence) {
  const {
    id = "untitled",
    frames,
    shots = [],
    events = [],
    music = null,
    effects = [],
    seed = 2024,
  } = sequence;

  if (!Number.isInteger(frames) || frames <= 0) {
    throw new TypeError(`frames must be a positive integer, got ${frames}`);
  }

  const expectedSamples = samplesForFrames(frames);
  const seconds = frames / FPS;

  // ---- music: one continuous pass -------------------------------------------
  let musicBus = null;
  if (music) {
    musicBus = engine.renderMusic({
      seconds,
      instrument: music.instrument ?? "inst_harp",
      intensity: music.intensity ?? 0.4,
      seed: music.seed ?? seed,
      targetPeakDb: music.targetPeakDb ?? -20,
    });
    if (!musicBus) throw new Error(`${id}: the composer produced no notes`);
    if (musicBus.length !== expectedSamples) {
      throw new Error(
        `${id}: music is ${musicBus.length} samples, the sequence needs ${expectedSamples}`);
    }
  }

  // ---- events ---------------------------------------------------------------
  const { sounding, editorial, problems } = classifyEvents(events, { frames });
  if (problems.length) {
    throw new Error(`${id}: ${problems.length} event problem(s)\n  ` + problems.join("\n  "));
  }

  const fxBus = engine.mix([], seconds);
  const placed = [];
  const missing = [];

  for (const ev of sounding) {
    const buf = engine.loadSound(ev.soundId);
    if (!buf) {
      // A missing sound is a dependency failure, not a reason to sound something else.
      missing.push({ frame: ev.frame, soundId: ev.soundId, label: ev.label ?? null });
      continue;
    }
    const at = ev.atSample;
    const gainDb = ev.gainDb ?? 0;
    const g = Math.pow(10, gainDb / 20);
    const len = Math.min(buf.length, fxBus.length - at);
    if (len <= 0) continue;
    for (let c = 0; c < 2; c++) {
      const src = buf.channels[Math.min(c, buf.numberOfChannels - 1)];
      const dst = fxBus.channels[c];
      for (let i = 0; i < len; i++) dst[at + i] += src[i] * g;
    }
    placed.push({
      class: ev.class,
      frame: ev.frame,
      atSample: at,
      soundId: ev.soundId,
      gainDb,
      objectId: ev.objectId ?? null,
      action: ev.action ?? null,
      label: ev.label ?? null,
    });
  }

  if (missing.length) {
    throw new Error(
      `${id}: ${missing.length} authorised sound(s) are not in the bank:\n  ` +
      missing.map((m) => `frame ${m.frame}: ${m.soundId}`).join("\n  "));
  }

  // ---- mix -----------------------------------------------------------------
  const master = engine.mix([musicBus, fxBus], seconds);
  if (master.length !== expectedSamples) {
    throw new Error(
      `${id}: master is ${master.length} samples, expected ${expectedSamples}`);
  }

  // A cue sheet the visual engine can consume: absolute samples only.
  const cues = placed
    .map((p) => ({ atSample: p.atSample, frame: p.frame, class: p.class,
                   soundId: p.soundId, gainDb: p.gainDb }))
    .sort((a, b) => a.atSample - b.atSample);

  return {
    id,
    frames,
    fps: FPS,
    sampleRate: SAMPLE_RATE,
    samplesPerFrame: SAMPLES_PER_FRAME,
    seconds,
    samples: master.length,
    shots: shots.length,
    music,
    events: { sounding: sounding.length, editorial: editorial.length,
              placed: placed.length },
    cueSheet: cues,
    editorialIgnored: editorial.map((e) => ({
      frame: e.frame, atSample: e.atSample, kind: e.kind ?? "cut",
      label: e.label ?? null,
    })),
    stems: { music: musicBus, effects: fxBus },
    master,
  };
}

/**
 * Play audio locked to a visual timeline.
 *
 * Both start from the same clock reading, and the audio is started at an offset into the
 * buffer rather than from its beginning: seeking the picture must seek the sound by the
 * same number of samples, not restart it.
 *
 * @param {AudioContext} ctx
 * @param {object} buffer  the engine buffer for the whole sequence
 * @param {object} opts    { startSample, clock, onPosition }
 */
export function playLocked(ctx, buffer, { startSample = 0, startAt = null } = {}) {
  const ab = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.channels[c];
    const dst = ab.getChannelData(c);
    for (let i = 0; i < src.length; i++) dst[i] = src[i];
  }

  const node = ctx.createBufferSource();
  node.buffer = ab;
  node.connect(ctx.destination);

  const offsetSec = startSample / buffer.sampleRate;
  const when = startAt ?? ctx.currentTime;
  node.start(when, offsetSec);

  return {
    node,
    startedAtContextTime: when,
    startedAtSample: startSample,
    /** Absolute sample index currently being heard. */
    positionSample() {
      const elapsed = ctx.currentTime - when;
      if (elapsed < 0) return startSample;
      return Math.min(buffer.length, startSample + Math.round(elapsed * buffer.sampleRate));
    },
    /** Absolute frame currently being heard; exact because the clock is 2000/frame. */
    positionFrame() {
      return Math.floor(this.positionSample() / SAMPLES_PER_FRAME);
    },
    stop() { try { node.stop(); } catch { /* already stopped */ } },
  };
}

/** WAV bytes for a rendered sequence, with the exact duration asserted first. */
export function exportSequence(engine, seq, opts = { bitDepth: 24 }) {
  const expected = samplesForFrames(seq.frames);
  if (seq.master.length !== expected) {
    throw new Error(
      `refusing to export: ${seq.master.length} samples, expected ${expected}`);
  }
  return engine.exportWav(seq.master, opts);
}
