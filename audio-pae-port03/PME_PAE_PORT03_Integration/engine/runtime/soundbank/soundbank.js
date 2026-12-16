/**
 * SoundBank: catalog, resolution, and PCM cache.
 *
 * The bank is data. A manifest describes every entry; this module resolves ids,
 * loads PCM lazily, and caches decoded buffers. Consumers must treat returned
 * buffers as read-only — they are shared across every event that uses them.
 *
 * Security posture: ids only. Absolute paths, traversal and URLs are rejected
 * in the JSON language before this class is reached, and are rejected again
 * here in case a caller bypasses the validator.
 */

import { AudioBuffer } from "../dsp/buffer.js";
import { decodeAudioFile } from "./decode.js";

export class SoundBank {
  constructor(manifest, { root, readFile } = {}) {
    if (!manifest || typeof manifest !== "object") throw new TypeError("manifest required");
    this.manifest = manifest;
    this.root = root;
    if (!this.root) throw new TypeError("root is required");
    this._readFile = readFile;
    if (!this._readFile) throw new TypeError("readFile is required");
    this._cache = new Map();
    this._index = new Map();

    for (const s of manifest.sounds || []) {
      if (!s.id) throw new Error("soundbank entry missing id");
      if (this._index.has(s.id)) throw new Error(`duplicate id: ${s.id}`);
      this._index.set(s.id, { ...s, kind: "sound" });
    }
    for (const i of manifest.instruments || []) {
      if (!i.id) throw new Error("instrument missing id");
      if (this._index.has(i.id)) throw new Error(`duplicate id: ${i.id}`);
      this._index.set(i.id, { ...i, kind: "instrument" });
    }
  }

  get size() { return this._index.size; }
  has(id) { return this._index.has(id); }
  soundIds() { return new Set((this.manifest.sounds || []).map((s) => s.id)); }
  instrumentIds() { return new Set((this.manifest.instruments || []).map((s) => s.id)); }

  entry(id) {
    const e = this._index.get(id);
    if (!e) throw new Error(`Unknown sound id: "${id}"`);
    return e;
  }

  tryEntry(id) { return this._index.get(id); }

  _resolveLocal(rel) {
    if (!rel || typeof rel !== "string") throw new Error("invalid asset path");
    if (/^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith("/") || rel.startsWith("\\\\") || rel.includes("..")) {
      throw new Error(`unsafe asset path in manifest: ${rel}`);
    }
    return `${this.root}/${rel}`;
  }

  _decode(file, targetRate) {
    const key = `${file}@${targetRate}`;
    const cached = this._cache.get(key);
    if (cached) return cached;
    const bytes = this._readFile(this._resolveLocal(file));
    const decoded = decodeAudioFile(bytes);
    const buf = new AudioBuffer(decoded.numberOfChannels, decoded.length, decoded.sampleRate);
    for (let c = 0; c < decoded.numberOfChannels; c++) buf.channels[c].set(decoded.channels[c]);
    this._cache.set(key, { buf, raw: decoded });
    return { buf, raw: decoded };
  }

  /**
   * Load a sound variant as stereo at the requested rate.
   * @returns {import("../dsp/buffer.js").AudioBuffer}
   */
  loadVariant(id, variantIndex, targetRate) {
    const entry = this.entry(id);
    if (entry.kind !== "sound") throw new Error(`${id} is not a sound`);
    const variants = entry.variants || [];
    if (variants.length === 0) throw new Error(`${id} has no variants`);
    const v = variants[((variantIndex % variants.length) + variants.length) % variants.length];
    const { buf } = this._decode(v.file, targetRate);
    return buf.sampleRate === targetRate ? buf : resample(buf, targetRate);
  }

  /** Metadata for a sound variant (loop points, duration). */
  variantMeta(id, variantIndex) {
    const entry = this.entry(id);
    const variants = entry.variants || [];
    if (variants.length === 0) return null;
    return variants[((variantIndex % variants.length) + variants.length) % variants.length];
  }

  variantCount(id) {
    const entry = this.entry(id);
    return (entry.variants || []).length;
  }

  /** Instrument samples with loaded PCM. */
  instrumentSounds(id, targetRate) {
    const inst = this.entry(id);
    if (inst.kind !== "instrument") throw new Error(`${id} is not an instrument`);
    return (inst.samples || [])
      .map((s) => {
        const { buf } = this._decode(s.file, targetRate);
        return {
          midi: s.midi,
          note: s.note,
          audio: buf.sampleRate === targetRate ? buf : resample(buf, targetRate),
        };
      })
      .sort((a, b) => a.midi - b.midi);
  }

  /** Manifest summary for the Audio Lab (no PCM). */
  manifestForBrowser() {
    return {
      version: this.manifest.version,
      generated: this.manifest.generated_utc,
      sounds: (this.manifest.sounds || []).map((s) => ({
        id: s.id, category: s.category, license: s.license, author: s.author,
        source: s.source, page: s.page, description: s.description,
        tags: s.tags || [], loopable: !!s.loopable,
        variants: (s.variants || []).map((v) => ({
          web_file: v.web_file, duration: v.duration, loopable: v.loopable,
        })),
      })),
      instruments: (this.manifest.instruments || []).map((i) => ({
        id: i.id, description: i.description, license: i.license,
        author: i.author, samples: (i.samples || []).length,
      })),
    };
  }
}

function resample(buf, targetRate) {
  if (buf.sampleRate === targetRate) return buf;
  const ratio = targetRate / buf.sampleRate;
  const n = Math.max(1, Math.round(buf.length * ratio));
  const out = new AudioBuffer(buf.numberOfChannels, n, targetRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const s = buf.channels[c];
    const d = out.channels[c];
    for (let i = 0; i < n; i++) {
      const pos = i / ratio;
      const j = pos | 0;
      const f = pos - j;
      const a = s[Math.min(j, s.length - 1)];
      const b = s[Math.min(j + 1, s.length - 1)];
      d[i] = a + (b - a) * f;
    }
  }
  return out;
}
