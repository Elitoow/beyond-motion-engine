/**
 * Field beds — recorded ambience as the foundation of an environment.
 *
 * This module exists because 0.2 got its ambience wrong in a specific way. Every
 * bed there was filtered noise: `room_tone`, `cabin`, `storm_wind`, `foliage`.
 * Noise in the 100-1200 Hz band *is* what the ear hears as wind, whatever it is
 * called, so six different environments all read as the same windy hiss. The
 * audited share of energy in that band was 27-95 % across all six scenes.
 *
 * A recording carries the thing noise cannot: a room has resonances, a forest has
 * discrete events, a street has passing vehicles. So a bed here is a real
 * recording, played continuously.
 *
 * Four rules, each a direct consequence of a failure in 0.2:
 *
 *   1. Never loop mechanically. A recording is played from a chosen offset and
 *      continued across a bed boundary with an equal-power crossfade into a
 *      *different* recording of the same family, so the same material never
 *      recurs at the same alignment.
 *
 *   2. No added reverb on a bed. The recording already contains the acoustics of
 *      the place it was made in. Convolving it with a second room doubles the
 *      reverb and turns any texture into the wash that made 0.2 sound artificial.
 *      Events still get the room; beds do not.
 *
 *   3. Distant treatment is gentle. A recording made at 2 m and played as though
 *      it were 80 m away is a lie; the perspective is baked in. Only a mild air
 *      absorption and a modest level change are applied.
 *
 *   4. No loudness normalisation per file. A quiet room and a busy street differ
 *      in level, and that difference is information.
 */

import { AudioBuffer, dbToGain, clamp } from "../dsp/buffer.js";
import { Biquad } from "../dsp/biquad.js";
import { Rng, deriveSeed } from "../dsp/rng.js";
import { decodeAudioFile } from "../soundbank/decode.js";

export const DEFAULT_FIELD_ROOT = "";

/**
 * Read-only catalog of prepared field recordings.
 *
 * Separate from SoundBank on purpose: those are short one-shots addressed as
 * events, these are minutes-long beds addressed as continuous layers. Mixing
 * them would make an event's "variant" selection meaningless.
 */
export class FieldBank {
  constructor(manifest, { root, readFile } = {}) {
    if (!manifest || !Array.isArray(manifest.beds)) throw new TypeError("field manifest with beds[] required");
    if (!root) throw new TypeError("field root is required");
    if (!readFile) throw new TypeError("readFile is required");
    this.root = root;
    this._readFile = readFile;
    this._index = new Map();
    this._cache = new Map();
    for (const b of manifest.beds) {
      if (!b.id) throw new Error("field bed missing id");
      if (this._index.has(b.id)) throw new Error(`duplicate field bed id: ${b.id}`);
      this._index.set(b.id, b);
    }
  }

  get size() { return this._index.size; }
  has(id) { return this._index.has(id); }
  ids() { return [...this._index.keys()]; }
  meta(id) { return this._index.get(id) ?? null; }

  _resolve(rel) {
    if (!rel || typeof rel !== "string") throw new Error("invalid field asset path");
    if (/^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith("/") || rel.startsWith("\\\\") || rel.includes("..")) {
      throw new Error(`unsafe field asset path: ${rel}`);
    }
    return `${this.root}/${rel}`;
  }

  /** Load a bed as stereo at the requested rate. Buffers are shared: treat as read-only. */
  load(id, targetRate = 48000) {
    const entry = this._index.get(id);
    if (!entry) throw new Error(`unknown field bed: "${id}"`);
    const key = `${id}@${targetRate}`;
    const hit = this._cache.get(key);
    if (hit) return hit;

    const bytes = this._readFile(this._resolve(entry.file));
    const dec = decodeAudioFile(bytes);
    const buf = new AudioBuffer(2, dec.length, dec.sampleRate);
    if (dec.numberOfChannels === 1) {
      buf.channels[0].set(dec.channels[0]);
      buf.channels[1].set(dec.channels[0]);
    } else {
      buf.channels[0].set(dec.channels[0]);
      buf.channels[1].set(dec.channels[1]);
    }
    const out = dec.sampleRate === targetRate ? buf : resampleStereo(buf, targetRate);
    this._cache.set(key, out);
    return out;
  }
}

/** Node-side loader. The browser variant lives with the web player. */
export function loadFieldBank({ root = "", manifest, readFile } = {}) {
  // Browser build: no filesystem. The caller supplies the parsed manifest and a reader
  // backed by whatever it preloaded. This is the only part of this file that differs
  // from the Node build; renderFieldBed and applyFieldDistance below are unchanged.
  if (!manifest) throw new Error("portable loadFieldBank requires a manifest");
  if (!readFile) throw new Error("portable loadFieldBank requires a readFile");
  return new FieldBank(manifest, { root, readFile });
}

/** Linear-interpolating resample; offline and deterministic. */
function resampleStereo(buf, targetRate) {
  const ratio = buf.sampleRate / targetRate;
  const n = Math.max(1, Math.round(buf.length / ratio));
  const out = new AudioBuffer(2, n, targetRate);
  for (let c = 0; c < 2; c++) {
    const src = buf.channels[c];
    const dst = out.channels[c];
    for (let i = 0; i < n; i++) {
      const x = i * ratio;
      const i0 = Math.min(src.length - 1, Math.floor(x));
      const i1 = Math.min(src.length - 1, i0 + 1);
      const f = x - i0;
      dst[i] = src[i0] * (1 - f) + src[i1] * f;
    }
  }
  return out;
}

/**
 * Render a continuous bed from one or more field recordings.
 *
 * The layer is assembled so that no material repeats at the same alignment:
 * the first recording starts at a random offset, and when it runs out the
 * following one is entered through an equal-power crossfade. With a 20-30 s scene
 * and 50-180 s recordings, most scenes never even reach a single boundary.
 *
 * @returns {{audio: AudioBuffer, meta: object}}
 */
export function renderFieldBed(duration, sampleRate, {
  bank,
  ids,
  seed = 0,
  crossfadeSec = 1.5,
  gainDb = 0,
} = {}) {
  if (!bank) throw new Error("renderFieldBed requires a bank");
  const list = (Array.isArray(ids) ? ids : [ids]).filter((id) => bank.has(id));
  if (list.length === 0) throw new Error(`no usable field bed in ${JSON.stringify(ids)}`);

  const n = Math.max(1, Math.round(duration * sampleRate));
  const out = new AudioBuffer(2, n, sampleRate);
  const rng = new Rng(deriveSeed(seed, `field:${list.join("+")}`));

  const fade = Math.max(64, Math.round(crossfadeSec * sampleRate));
  const used = [];
  let written = 0;
  let curIdx = rng.int(0, list.length - 1);
  let cur = bank.load(list[curIdx], sampleRate);
  // Start somewhere interior rather than always at sample 0, so two renders with
  // different seeds open on different moments of the same place.
  let pos = cur.length > n ? rng.int(0, cur.length - n) : rng.int(0, Math.max(0, Math.floor(cur.length / 4)));
  used.push({ id: list[curIdx], startSample: pos });

  let guard = 0;
  let firstSeam = undefined;
  while (written < n && guard++ < 4096) {
    const remaining = cur.length - pos;
    const need = n - written;

    // Case 1: this recording can supply everything still needed.
    if (remaining >= need) {
      copyInto(out, written, cur, pos, need);
      written += need;
      break;
    }

    // Case 2: hand over to another recording of the same family.
    const f = Math.min(fade, Math.floor(remaining / 2), Math.max(64, need));
    const body = remaining - f;
    if (body > 0) {
      copyInto(out, written, cur, pos, body);
      written += body;
      pos += body;
    }
    if (written >= n) break;

    const nextIdx = nextBedIndex(curIdx, list.length, rng);
    const next = bank.load(list[nextIdx], sampleRate);
    const avail = n - written;
    const ff = Math.min(f, avail, next.length);
    if (ff < 16) { curIdx = nextIdx; cur = next; pos = 0; continue; }

    // Equal power across the seam: cos^2 + sin^2 = 1 keeps a noise bed's energy
    // constant through the join, so there is no dip or bump.
    for (let c = 0; c < 2; c++) {
      const a = cur.channels[c];
      const b = next.channels[c];
      const o = out.channels[c];
      for (let i = 0; i < ff; i++) {
        const t = (i / ff) * Math.PI * 0.5;
        o[written + i] += a[Math.min(a.length - 1, pos + i)] * Math.cos(t);
        o[written + i] += b[i] * Math.sin(t);
      }
    }
    used.push({ id: list[nextIdx], crossfadeAt: written, crossfadeSamples: ff });
    if (firstSeam === undefined) firstSeam = written;
    written += ff;
    curIdx = nextIdx;
    cur = next;
    // Jump to a fresh interior point rather than continuing from the seam.
    //
    // Continuing forward would make a lone short recording repeat with a fixed
    // period of (length - crossfade), which is audible as a cycle the moment the
    // scene is longer than the file. Restarting at a random interior offset keeps
    // the material from ever recurring at the same alignment.
    pos = next.length > ff * 2
      ? rng.int(ff, Math.max(ff, next.length - ff))
      : 0;
  }

  if (gainDb) out.scale(dbToGain(gainDb));

  return {
    audio: out,
    meta: {
      beds: used.map((u) => u.id),
      boundaries: used.filter((u) => u.crossfadeAt !== undefined).length,
      seamSample: firstSeam,
      crossfadeSec,
      recordingsUsed: [...new Set(used.map((u) => u.id))],
    },
  };
}

function nextBedIndex(current, count, rng) {
  if (count <= 1) return current;
  // Never the same recording twice in a row: repeating one immediately is the
  // audible-period failure this whole module is written to avoid.
  const pick = rng.int(0, count - 2);
  return pick >= current ? pick + 1 : pick;
}

function copyInto(dst, dstOffset, src, srcOffset, len) {
  for (let c = 0; c < 2; c++) {
    const d = dst.channels[c];
    const s = src.channels[c];
    const n = Math.min(len, d.length - dstOffset, s.length - srcOffset);
    if (n > 0) d.set(s.subarray(srcOffset, srcOffset + n), dstOffset);
  }
}

/**
 * Distance treatment for a recorded bed.
 *
 * Deliberately much milder than what synthesis needed. The recording already has
 * a perspective; this only adds the air absorption a slightly greater distance
 * would add, and a gentle level falloff. Applying the 0.2 curve (a steep lowpass
 * that reached 350 Hz in an enclosed room) would muffle a real recording into
 * something worse than the noise it replaced.
 */
export function applyFieldDistance(layer, position, room, sampleRate) {
  const d = clamp(position?.y ?? 0.3, 0, 1);
  // Air absorption: 20 kHz at the listener, about 9 kHz at the far wall. Gentle.
  const cut = 20000 * Math.pow(0.62, d * 2.2) * (1 - 0.12 * clamp(room?.enclosure ?? 0, 0, 1));
  for (let c = 0; c < 2; c++) {
    const f = new Biquad("lowpass", sampleRate).set("lowpass", Math.max(2500, cut), 0.7);
    f.processInPlace(layer.channels[c]);
  }
  // Level falls with distance, but not so hard that a distant bed disappears:
  // a distant street is quiet, not silent.
  layer.scale(1 / (1 + 0.55 * d * d));
}

/** Constant-power pan for a bed, matching the event path's convention. */
export function panGains(x) {
  const angle = ((clamp(x, -1, 1) + 1) * Math.PI) / 4;
  return { left: Math.cos(angle) * Math.SQRT2, right: Math.sin(angle) * Math.SQRT2 };
}
