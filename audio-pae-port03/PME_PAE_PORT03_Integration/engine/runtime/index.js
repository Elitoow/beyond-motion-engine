/**
 * PAE 0.1 public API.
 *
 * This is the surface the Motion Engine, the CLI and the Audio Lab talk to.
 * Names mirror the integration contract in the mission; signatures are stable
 * within 0.1.
 */

import { loadSoundBank, DEFAULT_SOUNDBANK_ROOT } from "./soundbank/loader.js";
import { validateProject, assertValidProject, LIMITS } from "./language/validate.js";
import { Renderer } from "./engine/render.js";
import { encodeWav, encodeWavBuffer } from "./core/wav.js";
import { Timeline } from "./core/timeline.js";
import { analyzeAudio } from "./quality/analyze.js";
import { compose } from "./composer/composer.js";
import { buildSoundscape } from "./soundscape/soundscape.js";
import { ENVIRONMENTS, ENVIRONMENT_NAMES } from "./soundscape/environments.js";
import { PROFILES, STYLE_NAMES } from "./composer/profiles.js";
import { inferProject, intentToProject } from "./language/intent.js";

export { loadSoundBank, DEFAULT_SOUNDBANK_ROOT };
export { validateProject, assertValidProject, LIMITS };
export { Renderer };
export { encodeWav, encodeWavBuffer };
export { Timeline };
export { analyzeAudio };
export { compose };
export { buildSoundscape };
export { ENVIRONMENTS, ENVIRONMENT_NAMES };
export { PROFILES, STYLE_NAMES };
export { inferProject, intentToProject };

let _defaultBank = null;

/** Lazily load the bundled soundbank. */
export function getSoundBank(opts = {}) {
  if (opts.root || opts.manifestPath) return loadSoundBank(opts);
  if (!_defaultBank) _defaultBank = loadSoundBank({ root: DEFAULT_SOUNDBANK_ROOT });
  return _defaultBank;
}

/** 1. Validate a project. Returns { ok, errors, warnings }. */
export function validateAudioProject(project, { soundbank } = {}) {
  const bank = soundbank || safeBank();
  return validateProject(project, {
    soundIds: bank ? bank.soundIds() : null,
    instrumentIds: bank ? bank.instrumentIds() : null,
  });
}

function safeBank() {
  try {
    return getSoundBank();
  } catch {
    return null;
  }
}

/**
 * 2. Compile: validate, normalise, and expand into a resolved render plan.
 * Does not render audio; useful for previews and for the Motion Engine to
 * inspect the timeline before committing to a render.
 */
export function compileAudioProject(project, { soundbank } = {}) {
  const bank = soundbank || getSoundBank();
  assertValidProject(project, {
    soundIds: bank.soundIds(),
    instrumentIds: bank.instrumentIds(),
  });

  const sampleRate = project.sampleRate || 48000;
  const timeline = new Timeline(sampleRate, project.frameRate || 30, project.duration);
  const plan = {
    pae: project.pae,
    duration: project.duration,
    sampleRate,
    seed: project.seed ?? 0,
    timeline: {
      frameRate: timeline.frameRate,
      frames: Math.round(project.duration * timeline.frameRate),
      samples: timeline.length,
      exactFrameMapping: timeline.exactFrameMapping,
    },
    sources: [],
  };

  if (project.environment) {
    const scape = buildSoundscape({
      type: project.environment.type,
      perspective: project.environment.perspective,
      intensity: project.environment.intensity,
      density: project.environment.density,
      distance: project.environment.distance,
      movement: project.environment.movement,
      duration: project.environment.duration ?? project.duration,
      seed: project.seed ?? 0,
    });
    plan.sources.push({
      kind: "environment",
      type: project.environment.type,
      clipCount: scape.clips.length,
      bedCount: scape.beds.length,
      meta: scape.meta,
    });
  }

  if (project.music) {
    const composed = compose({
      style: project.music.style || "nostalgic",
      key: project.music.key || "A minor",
      duration: project.music.duration ?? project.duration,
      intensity: project.music.intensity ?? 0.5,
      seed: project.seed ?? 0,
      instrumentOverride: project.music.instrument || null,
    });
    plan.sources.push({
      kind: "music",
      style: project.music.style,
      tempo: composed.meta.tempo,
      scale: composed.meta.scale,
      progression: composed.meta.progression,
      noteCount: composed.meta.noteCount,
      tracks: composed.tracks.map((t) => ({
        id: t.id, instrument: t.instrument, notes: t.notes.length,
      })),
    });
  }

  plan.events = (project.events || []).map((e) => {
    const meta = bank.variantMeta(e.sound, e.variant ?? 0);
    return {
      sound: e.sound,
      time: e.time,
      atFrame: timeline.secondsToFrame(e.time),
      atSample: timeline.secondsToSample(e.time),
      duration: e.duration ?? meta?.duration ?? null,
      license: bank.entry(e.sound).license,
    };
  });

  if (project.tracks) {
    plan.sources.push({ kind: "tracks", count: project.tracks.length });
  }

  return plan;
}

/**
 * 3. Render a project to an AudioBuffer.
 * @param {object} project
 * @param {object} opts { soundbank, sampleRate, stems, analyze }
 */
export function renderAudio(project, { soundbank, sampleRate, ...rest } = {}) {
  const bank = soundbank || getSoundBank();
  const renderer = new Renderer(bank, { sampleRate: sampleRate || project.sampleRate || 48000 });
  return renderer.render(project, rest);
}

/**
 * 4. Render a time range.
 *
 * Renders the full timeline and slices, which is the only way to guarantee that
 * reverb tails and modulating beds match a full render exactly. The reason is
 * documented rather than hidden: a partial render with independent reverb state
 * would sound different at the seam, and this API promises it will not.
 */
export function renderAudioRange(project, startSec, durationSec, { soundbank, sampleRate, ...rest } = {}) {
  const end = Math.min(project.duration, startSec + durationSec);
  if (startSec < 0 || durationSec <= 0 || startSec >= project.duration) {
    throw new RangeError(`Invalid range: start=${startSec}, duration=${durationSec}, project=${project.duration}`);
  }
  const full = renderAudio(project, { soundbank, sampleRate, ...rest });
  const sr = full.audio.sampleRate;
  const s = Math.round(startSec * sr);
  const e = Math.round(end * sr);
  const slice = full.audio.slice(s, e);
  return {
    ...full,
    audio: slice,
    report: {
      ...full.report,
      range: { start: startSec, end, duration: e / sr - s / sr },
      fullRenderDuration: full.report.duration,
      note: "range rendered from the full timeline so reverb and modulation match exactly",
    },
  };
}

/** 5. Export an AudioBuffer as a WAV byte array. */
export function exportWav(audioBuffer, { bitDepth = 24, float = false, dither = true } = {}) {
  return encodeWav(audioBuffer, { bitDepth, float, dither });
}

/** Export as a Node Buffer. */
export function exportWavBuffer(audioBuffer, opts) {
  return encodeWavBuffer(audioBuffer, opts);
}

/** 6. Manifest of the soundbank, for catalogues and the Audio Lab. */
export function getSoundBankManifest({ soundbank } = {}) {
  const bank = soundbank || getSoundBank();
  return bank.manifestForBrowser();
}

/** 7. Resolve a sound id to its metadata (throws on unknown id). */
export function resolveSound(id, { soundbank } = {}) {
  const bank = soundbank || getSoundBank();
  return bank.entry(id);
}

/**
 * 8. Frame-accurate event helper for the future Motion Engine.
 * Converts a motion frame index into seconds and a sample index.
 */
export function motionEventAtFrame(project, frame) {
  const sr = project.sampleRate || 48000;
  const fr = project.frameRate || 30;
  const t = new Timeline(sr, fr, project.duration);
  return {
    frame,
    seconds: t.frameToSeconds(frame),
    sample: t.frameToSample(frame),
  };
}
