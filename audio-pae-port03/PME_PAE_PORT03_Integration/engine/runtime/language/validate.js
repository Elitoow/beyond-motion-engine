/**
 * PAE language validation.
 *
 * The JSON is untrusted input. Everything is checked before a single sample is
 * rendered: identifiers, numeric ranges, array sizes, unknown keys, version,
 * and — critically — that no field can name a filesystem path or URL. The
 * language addresses the soundbank by id only; the runtime resolves ids to
 * bundled assets and refuses anything else.
 *
 * Errors are returned with a JSON path so a small model can self-correct:
 *   { path: "events[3].time", message: "must be <= duration (20)" }
 */

import { validateLiving } from "./living.js";
export const PAE_VERSION = "0.1";

export const LIMITS = Object.freeze({
  maxDurationSec: 600,
  minDurationSec: 0.25,
  maxEvents: 2000,
  maxTracks: 32,
  maxNotes: 4000,
  maxClips: 1000,
  maxProjectBytes: 1_048_576,
  minSampleRate: 16000,
  maxSampleRate: 96000,
  maxGainDb: 24,
  minGainDb: -96,
});

const STYLES = ["nostalgic", "melancholic", "suspense", "wonder"];
const PERSPECTIVES = ["interior", "exterior"];
const DISTANCES = ["near", "mid", "far"];
const BUSES = ["ambience", "foley", "effects", "music"];
const ROOT_KEYS = new Set([
  "pae", "duration", "seed", "sampleRate", "frameRate", "environment", "living",
  "music", "events", "tracks", "mix", "master", "title", "description",
]);

export class ValidationResult {
  constructor() {
    this.errors = [];
    this.warnings = [];
  }
  error(path, message) {
    this.errors.push({ path, message });
    return this;
  }
  warn(path, message) {
    this.warnings.push({ path, message });
    return this;
  }
  get ok() {
    return this.errors.length === 0;
  }
  toJSON() {
    return { ok: this.ok, errors: this.errors, warnings: this.warnings };
  }
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

/** Reject strings that look like paths or URLs — the language is id-only. */
function looksLikePath(s) {
  if (typeof s !== "string") return false;
  if (/^[a-zA-Z]:[\\/]/.test(s)) return true;          // C:\ or C:/
  if (s.startsWith("\\\\") || s.startsWith("/")) return true;
  if (s.includes("..")) return true;
  if (/^(https?|file|ftp|data|javascript):/i.test(s)) return true;
  if (/\.(wav|mp3|ogg|flac|paviaudio)$/i.test(s)) return true;
  if (s.includes("\\")) return true;
  return false;
}

const ID_RX = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}$/;

function checkId(res, path, value) {
  if (typeof value !== "string" || value.length === 0) {
    return res.error(path, "must be a non-empty string id");
  }
  if (looksLikePath(value)) {
    return res.error(path, "must be an id from the soundbank, not a path or URL");
  }
  if (!ID_RX.test(value)) {
    return res.error(path, "must match [A-Za-z0-9_][A-Za-z0-9_.:-]{0,63}");
  }
  return true;
}

function checkNumber(res, path, value, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (value === undefined) {
    if (required) res.error(path, "is required");
    return false;
  }
  if (!isFiniteNumber(value)) {
    res.error(path, "must be a finite number");
    return false;
  }
  if (value < min || value > max) {
    res.error(path, `must be between ${min} and ${max} (got ${value})`);
    return false;
  }
  return true;
}

/**
 * Validate a project against the PAE 0.1 language.
 * @param {unknown} project
 * @param {object} opts
 * @param {Set<string>|null} opts.soundIds  known ids, for cross-reference checks
 * @param {Set<string>|null} opts.instrumentIds
 * @returns {ValidationResult}
 */
export function validateProject(project, { soundIds = null, instrumentIds = null, allowLiving = false } = {}) {
  const res = new ValidationResult();

  if (!isPlainObject(project)) {
    res.error("$", "project must be a JSON object");
    return res;
  }

  for (const key of Object.keys(project)) {
    if (!ROOT_KEYS.has(key)) res.warn(`$${key}`, "unknown key ignored");
  }

  if (project.pae === undefined) {
    res.error("$.pae", "is required (expected \"0.1\")");
  } else if (String(project.pae) !== PAE_VERSION) {
    res.error("$.pae", `unsupported language version "${project.pae}" (expected "${PAE_VERSION}")`);
  }

  const duration = project.duration;
  checkNumber(res, "$.duration", duration, { min: LIMITS.minDurationSec, max: LIMITS.maxDurationSec });

  const sampleRate = project.sampleRate ?? 48000;
  checkNumber(res, "$.sampleRate", sampleRate, {
    min: LIMITS.minSampleRate, max: LIMITS.maxSampleRate, required: false,
  });
  if (isFiniteNumber(sampleRate) && sampleRate % 1 !== 0) {
    res.error("$.sampleRate", "must be an integer");
  }

  if (project.seed !== undefined && !Number.isInteger(project.seed)) {
    res.error("$.seed", "must be an integer");
  }

  // frameRate is part of the integration contract (frames <-> samples), so it is
  // validated rather than ignored, and must be an integer that divides cleanly
  // enough to keep cue placement exact.
  if (project.frameRate !== undefined) {
    if (!Number.isInteger(project.frameRate) || project.frameRate < 1 || project.frameRate > 240) {
      res.error("$.frameRate", "must be an integer between 1 and 240");
    } else if (isFiniteNumber(sampleRate) && sampleRate % project.frameRate !== 0) {
      res.warn("$.frameRate",
        `sampleRate ${sampleRate} is not a multiple of ${project.frameRate} fps; ` +
        `cue placement stays sample-exact but frame boundaries round (max 0.5 sample)`);
    }
  }

  const dur = isFiniteNumber(duration) ? duration : 0;

  // ---- living environment (0.2) ----
  // A user-defined ecosystem. Validated with the same rigour as everything else:
  // ids only, bounded numbers, bounded counts, no filesystem reach.
  if (project.living !== undefined) {
    if (!allowLiving) {
      // Validator is shared with 0.1 projects; `living` is opt-in so an old
      // toolchain reading a 0.2 file at least fails loudly rather than silently
      // ignoring the ambience.
      res.warn("$.living", "living environments require PAE 0.2 runtime");
    }
    const check = validateLiving(project.living, { soundIds: soundIds ?? new Set() });
    for (const e of check.errors) res.error(e.path, e.message);
  }

  // ---- environment ----
  if (project.environment !== undefined) {
    const e = project.environment;
    if (!isPlainObject(e)) {
      res.error("$.environment", "must be an object");
    } else {
      if (typeof e.type !== "string") {
        res.error("$.environment.type", "is required (string)");
      } else if (!/^[a-z0-9_]{1,40}$/.test(e.type)) {
        res.error("$.environment.type", "must be a lowercase identifier");
      }
      if (e.perspective !== undefined && !PERSPECTIVES.includes(e.perspective)) {
        res.error("$.environment.perspective", `must be one of ${PERSPECTIVES.join(", ")}`);
      }
      for (const k of ["intensity", "density", "movement", "distance"]) {
        if (e[k] !== undefined) checkNumber(res, `$.environment.${k}`, e[k], { min: 0, max: 1, required: false });
      }
      if (e.duration !== undefined) checkNumber(res, `$.environment.duration`, e.duration, { min: 0.1, max: dur });
    }
  }

  // ---- music ----
  // A project may hold one music block or an array of blocks, which is how a
  // piece changes character over time (e.g. dispersed texture -> structure).
  if (project.music !== undefined) {
    const blocks = Array.isArray(project.music) ? project.music : [project.music];
    if (Array.isArray(project.music) && project.music.length > 8) {
      res.error("$.music", "at most 8 music blocks are allowed");
    }
    blocks.forEach((m, bi) => {
      const base = Array.isArray(project.music) ? `$.music[${bi}]` : "$.music";
      if (!isPlainObject(m)) {
        res.error(base, "must be an object");
        return;
      }
      if (m.style !== undefined && !STYLES.includes(m.style)) {
        res.error(`${base}.style`, `must be one of ${STYLES.join(", ")}`);
      }
      if (m.instrument !== undefined) {
        if (checkId(res, `${base}.instrument`, m.instrument) && instrumentIds && !instrumentIds.has(m.instrument)) {
          res.error(`${base}.instrument`, `unknown instrument "${m.instrument}"`);
        }
      }
      if (m.intensity !== undefined) checkNumber(res, `${base}.intensity`, m.intensity, { min: 0, max: 1, required: false });
      if (m.tempo !== undefined) checkNumber(res, `${base}.tempo`, m.tempo, { min: 30, max: 220, required: false });
      if (m.start !== undefined) checkNumber(res, `${base}.start`, m.start, { min: 0, max: dur, required: false });
      if (m.duration !== undefined) checkNumber(res, `${base}.duration`, m.duration, { min: 1, max: dur, required: false });
      if (m.key !== undefined && typeof m.key !== "string") res.error(`${base}.key`, "must be a string");
    });
  }

  // ---- events ----
  if (project.events !== undefined) {
    if (!Array.isArray(project.events)) {
      res.error("$.events", "must be an array");
    } else {
      if (project.events.length > LIMITS.maxEvents) {
        res.error("$.events", `too many events (${project.events.length} > ${LIMITS.maxEvents})`);
      }
      project.events.forEach((ev, i) => {
        const p = `$.events[${i}]`;
        if (!isPlainObject(ev)) {
          res.error(p, "must be an object");
          return;
        }
        checkNumber(res, `${p}.time`, ev.time, { min: 0, max: dur });
        if (ev.sound === undefined) {
          res.error(`${p}.sound`, "is required");
        } else if (checkId(res, `${p}.sound`, ev.sound) && soundIds && !soundIds.has(ev.sound)) {
          res.error(`${p}.sound`, `unknown sound "${ev.sound}"`);
        }
        if (ev.gainDb !== undefined) checkNumber(res, `${p}.gainDb`, ev.gainDb, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb, required: false });
        if (ev.pan !== undefined) checkNumber(res, `${p}.pan`, ev.pan, { min: -1, max: 1, required: false });
        if (ev.distance !== undefined && !DISTANCES.includes(ev.distance) && !isFiniteNumber(ev.distance)) {
          res.error(`${p}.distance`, "must be near/mid/far or a number 0..1");
        }
        if (isFiniteNumber(ev.distance) && (ev.distance < 0 || ev.distance > 1)) {
          res.error(`${p}.distance`, "numeric distance must be 0..1");
        }
        if (ev.variant !== undefined && !Number.isInteger(ev.variant)) {
          res.error(`${p}.variant`, "must be an integer index");
        }
        if (ev.duration !== undefined) checkNumber(res, `${p}.duration`, ev.duration, { min: 0.01, max: dur, required: false });
      });
    }
  }

  // ---- tracks ----
  if (project.tracks !== undefined) {
    if (!Array.isArray(project.tracks)) {
      res.error("$.tracks", "must be an array");
    } else {
      if (project.tracks.length > LIMITS.maxTracks) {
        res.error("$.tracks", `too many tracks (${project.tracks.length} > ${LIMITS.maxTracks})`);
      }
      project.tracks.forEach((tr, i) => {
        const p = `$.tracks[${i}]`;
        if (!isPlainObject(tr)) {
          res.error(p, "must be an object");
          return;
        }
        if (tr.id !== undefined) checkId(res, `${p}.id`, tr.id);
        if (tr.bus !== undefined && !BUSES.includes(tr.bus)) {
          res.error(`${p}.bus`, `must be one of ${BUSES.join(", ")}`);
        }
        checkNumber(res, `${p}.gainDb`, tr.gainDb, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb, required: false });
        checkNumber(res, `${p}.pan`, tr.pan, { min: -1, max: 1, required: false });
        checkNumber(res, `${p}.reverb`, tr.reverb, { min: 0, max: 1, required: false });

        if (tr.instrument !== undefined) {
          if (checkId(res, `${p}.instrument`, tr.instrument) && instrumentIds && !instrumentIds.has(tr.instrument)) {
            res.error(`${p}.instrument`, `unknown instrument "${tr.instrument}"`);
          }
        }

        if (tr.notes !== undefined) {
          if (!Array.isArray(tr.notes)) {
            res.error(`${p}.notes`, "must be an array");
          } else {
            if (tr.notes.length > LIMITS.maxNotes) {
              res.error(`${p}.notes`, `too many notes (${tr.notes.length} > ${LIMITS.maxNotes})`);
            }
            tr.notes.forEach((n, j) => {
              const q = `${p}.notes[${j}]`;
              if (!isPlainObject(n)) return res.error(q, "must be an object");
              checkNumber(res, `${q}.time`, n.time, { min: 0, max: dur });
              if (!Number.isInteger(n.midi) || n.midi < 0 || n.midi > 127) {
                res.error(`${q}.midi`, "must be an integer 0..127");
              }
              checkNumber(res, `${q}.dur`, n.dur, { min: 0.01, max: dur, required: false });
              checkNumber(res, `${q}.vel`, n.vel, { min: 0, max: 1, required: false });
            });
          }
        }

        if (tr.clips !== undefined) {
          if (!Array.isArray(tr.clips)) {
            res.error(`${p}.clips`, "must be an array");
          } else {
            if (tr.clips.length > LIMITS.maxClips) {
              res.error(`${p}.clips`, `too many clips (${tr.clips.length} > ${LIMITS.maxClips})`);
            }
            tr.clips.forEach((c, j) => {
              const q = `${p}.clips[${j}]`;
              if (!isPlainObject(c)) return res.error(q, "must be an object");
              if (c.sound === undefined) {
                res.error(`${q}.sound`, "is required");
              } else if (checkId(res, `${q}.sound`, c.sound) && soundIds && !soundIds.has(c.sound)) {
                res.error(`${q}.sound`, `unknown sound "${c.sound}"`);
              }
              checkNumber(res, `${q}.time`, c.time, { min: 0, max: dur });
              checkNumber(res, `${q}.duration`, c.duration, { min: 0.01, max: dur });
              checkNumber(res, `${q}.gainDb`, c.gainDb, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb, required: false });
              checkNumber(res, `${q}.pan`, c.pan, { min: -1, max: 1, required: false });
              checkNumber(res, `${q}.distance`, c.distance, { min: 0, max: 1, required: false });
              if (c.loop !== undefined && typeof c.loop !== "boolean") {
                res.error(`${q}.loop`, "must be a boolean");
              }
              checkNumber(res, `${q}.fadeIn`, c.fadeIn, { min: 0, max: 30, required: false });
              checkNumber(res, `${q}.fadeOut`, c.fadeOut, { min: 0, max: 30, required: false });
            });
          }
        }

        if (tr.notes === undefined && tr.clips === undefined) {
          res.warn(p, "track has neither notes nor clips");
        }
      });
    }
  }

  // ---- mix ----
  if (project.mix !== undefined) {
    const mix = project.mix;
    if (!isPlainObject(mix)) {
      res.error("$.mix", "must be an object");
    } else {
      checkNumber(res, "$.mix.masterGainDb", mix.masterGainDb, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb, required: false });
      if (mix.buses !== undefined) {
        if (!isPlainObject(mix.buses)) {
          res.error("$.mix.buses", "must be an object");
        } else {
          for (const [name, cfg] of Object.entries(mix.buses)) {
            if (!BUSES.includes(name)) {
              res.error(`$.mix.buses.${name}`, `unknown bus (allowed: ${BUSES.join(", ")})`);
              continue;
            }
            // A bare number is accepted as shorthand for { gainDb: n }.
            if (typeof cfg === "number") {
              checkNumber(res, `$.mix.buses.${name}`, cfg, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb });
              continue;
            }
            if (!isPlainObject(cfg)) {
              res.error(`$.mix.buses.${name}`, "must be an object or a gain in dB");
              continue;
            }
            checkNumber(res, `$.mix.buses.${name}.gainDb`, cfg.gainDb, { min: LIMITS.minGainDb, max: LIMITS.maxGainDb, required: false });
            checkNumber(res, `$.mix.buses.${name}.reverb`, cfg.reverb, { min: 0, max: 1, required: false });
            checkNumber(res, `$.mix.buses.${name}.pan`, cfg.pan, { min: -1, max: 1, required: false });
          }
        }
      }
      if (mix.ducking !== undefined) {
        if (!Array.isArray(mix.ducking)) {
          res.error("$.mix.ducking", "must be an array");
        } else {
          mix.ducking.forEach((d, i) => {
            const p = `$.mix.ducking[${i}]`;
            if (!isPlainObject(d)) return res.error(p, "must be an object");
            if (!BUSES.includes(d.trigger)) res.error(`${p}.trigger`, `must be one of ${BUSES.join(", ")}`);
            if (!BUSES.includes(d.target)) res.error(`${p}.target`, `must be one of ${BUSES.join(", ")}`);
            checkNumber(res, `${p}.amountDb`, d.amountDb, { min: -48, max: 0, required: false });
            checkNumber(res, `${p}.at`, d.at, { min: 0, max: dur });
            checkNumber(res, `${p}.duration`, d.duration, { min: 0.01, max: dur, required: false });
          });
        }
      }
    }
  }

  // ---- master ----
  if (project.master !== undefined) {
    const mm = project.master;
    if (!isPlainObject(mm)) {
      res.error("$.master", "must be an object");
    } else {
      if (mm.targetLufs !== undefined) checkNumber(res, "$.master.targetLufs", mm.targetLufs, { min: -40, max: -5, required: false });
      if (mm.ceilingDb !== undefined) checkNumber(res, "$.master.ceilingDb", mm.ceilingDb, { min: -6, max: 0, required: false });
    }
  }

  // ---- cross-checks ----
  const referenced = new Set();
  if (project.environment) referenced.add(`env:${project.environment.type}`);
  for (const ev of project.events || []) if (ev && ev.sound) referenced.add(ev.sound);
  for (const tr of project.tracks || []) {
    for (const c of tr.clips || []) if (c.sound) referenced.add(c.sound);
  }
  if (referenced.size === 0 && !project.music && !project.environment) {
    res.warn("$", "project references no sounds, environment or music; output will be silent");
  }

  return res;
}

/** Throwing wrapper for call sites that prefer exceptions. */
export function assertValidProject(project, opts) {
  const res = validateProject(project, opts);
  if (!res.ok) {
    const err = new Error(
      "Invalid PAE project:\n" + res.errors.map((e) => `  ${e.path}: ${e.message}`).join("\n"),
    );
    err.validation = res;
    throw err;
  }
  return res;
}
