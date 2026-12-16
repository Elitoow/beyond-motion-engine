/**
 * PAE Portable — public API.
 *
 * This is the engine, not a reimplementation. It imports the same modules the Node build
 * uses; the only difference is that the banks arrive over HTTP and are held in memory
 * before a render starts.
 *
 * Rendering happens in the engine's own buffers, sample by sample, and WebAudio is used
 * only to play the result. That split is deliberate: an OfflineAudioContext graph would
 * make the browser's own DSP part of the output, and then the browser render could never
 * be compared to the Node render. Here the two produce the same samples because they run
 * the same code.
 */

import { compose, encodeWav } from "./runtime/index.js";
import { AudioBuffer, dbToGain } from "./runtime/dsp/buffer.js";
import { pitchShift } from "./runtime/synth/instrument.js";
import { renderMotion } from "./runtime/expressive/expression-render.js";
import { resolveSequence, DEFAULT_FPS, frameToSample } from "./runtime/expressive/motion-contract.js";
import { decodeAudioFile } from "./runtime/soundbank/decode.js";
import { loadSoundBankFromUrl, fetchJson } from "./runtime/soundbank/loader.js";

export { AudioBuffer, dbToGain, frameToSample, DEFAULT_FPS };

const SR = 48000;

/**
 * Load the banks and return an engine handle.
 *
 * Everything is fetched before this resolves, so no render can ever await mid-stream.
 */
export async function createEngine({ assetsUrl = "./assets", onProgress } = {}) {
  const base = assetsUrl.replace(/\/+$/, "");
  const { bank, files, manifest } = await loadSoundBankFromUrl(base, { onProgress });

  // The FoleyBank is a second catalog over the same directory. It is loaded when present:
  // without it, actions that resolve through it would silently fall back to another
  // sound, which is the substitution this project has spent several rounds removing.
  let foley = { entries: [] };
  try {
    foley = await fetchJson(`${base}/foley/FoleyBank01.json`);
  } catch {
    foley = { entries: [] };
  }

  const engine = {
    bank,
    foley,
    files,
    manifest,
    sampleRate: SR,

    /** Render a passage of music with an original instrument. */
    renderMusic({ seconds = 4, instrument = "inst_harp", intensity = 0.4,
                  style = "wonder", key = "A minor", seed = 2024,
                  targetPeakDb = -18 } = {}) {
      const composed = compose({
        style, key, duration: seconds, seed, intensity, instrumentOverride: instrument,
      });
      const n = Math.round(seconds * SR);
      const out = new AudioBuffer(2, n, SR);
      let placed = 0;

      for (const track of composed.tracks ?? []) {
        if (!track.notes?.length) continue;
        let samples;
        try { samples = bank.instrumentSounds(track.instrument, SR); } catch { samples = null; }
        if (!samples || !samples.length) {
          // Refuse rather than skip. A bank that lacks an instrument the composer wrote
          // for must not turn into a quieter render that still reports success — that is
          // exactly how two percussion notes disappeared and made a 24 s sequence differ
          // from Node by 4% of its samples.
          throw new Error(
            `renderMusic: the composer wrote ${(track.notes || []).length} note(s) for ` +
            `"${track.instrument}", but that instrument is not in the loaded bank. ` +
            `Install it or change the composition; dropping the notes is not an option.`);
        }
        const sorted = [...samples].sort((a, b) =>
          (a.midi ?? 60) - (b.midi ?? 60) ||
          (a.audio?.length ?? 0) - (b.audio?.length ?? 0) ||
          String(a.note ?? "").localeCompare(String(b.note ?? "")));

        for (const note of track.notes) {
          if (note.time >= seconds) continue;
          let best = sorted[0], bestDist = Infinity;
          for (const s of sorted) {
            const d = Math.abs((s.midi ?? 60) - note.midi);
            if (d < bestDist) { bestDist = d; best = s; }
          }
          const shifted = pitchShift(best.audio, note.midi - (best.midi ?? 60));
          const start = Math.max(0, Math.round(note.time * SR));
          const len = Math.min(shifted.length, n - start);
          if (len <= 0) continue;

          const fin = Math.min(Math.round(0.005 * SR), Math.floor(len / 3));
          const fout = Math.min(Math.round(0.04 * SR), Math.floor(len / 3));
          const vel = dbToGain((note.vel ?? 0.7) * 12 - 12 + (track.gainDb ?? 0));
          const angle = (((track.pan ?? 0) + 1) * Math.PI) / 4;

          for (let c = 0; c < 2; c++) {
            const src = shifted.channels[Math.min(c, shifted.numberOfChannels - 1)];
            const dst = out.channels[c];
            const g = vel * (c === 0 ? Math.cos(angle) * Math.SQRT2 : Math.sin(angle) * Math.SQRT2);
            for (let i = 0; i < len; i++) {
              let env = 1;
              if (i < fin) env = i / fin;
              else if (i > len - fout) env = Math.max(0, (len - i) / fout);
              dst[start + i] += src[i] * g * env;
            }
          }
          placed++;
        }
      }

      if (placed === 0) return null;
      const p = out.peakDb();
      if (Number.isFinite(p) && p > -100) out.scale(dbToGain(targetPeakDb - p));
      return out;
    },

    /** Load one bank entry as a stereo buffer at the engine's rate. */
    loadSound(id) {
      if (bank.has(id)) {
        const entry = bank.tryEntry(id);
        if (entry?.kind === "instrument") {
          const samples = bank.instrumentSounds(id, SR);
          if (!samples.length) return null;
          const sorted = [...samples].sort((a, b) =>
          (a.midi ?? 60) - (b.midi ?? 60) ||
          (a.audio?.length ?? 0) - (b.audio?.length ?? 0) ||
          String(a.note ?? "").localeCompare(String(b.note ?? "")));
          return sorted[Math.floor(sorted.length / 2)].audio.clone();
        }
        return bank.loadVariant(id, 0, SR).clone();
      }
      const e = (foley.entries || []).find((x) => x.id === id);
      if (!e) return null;
      const rel = e.variants[0].file;
      const bytes = files.get(`${base}/${rel}`);
      if (!bytes) throw new Error(`foley asset not preloaded: ${rel}`);
      const dec = decodeAudioFile(bytes);
      const tmp = new AudioBuffer(2, dec.length, dec.sampleRate);
      if (dec.numberOfChannels === 1) {
        tmp.channels[0].set(dec.channels[0]);
        tmp.channels[1].set(dec.channels[0]);
      } else {
        tmp.channels[0].set(dec.channels[0]);
        tmp.channels[1].set(dec.channels[1]);
      }
      return tmp;
    },

    /**
     * Resolve a declared event list into sounds and place them on a bus.
     *
     * `intent: "silent"` returns no sound. It is not an error and it is not silent
     * failure: it is the contract saying this moment should not be sounded.
     */
    renderEvents(events, { seconds = 4, fps = DEFAULT_FPS, seed = 2024,
                           style = { exaggeration: 1 }, gainDb = 0 } = {}) {
      const seq = resolveSequence(events, foley, { fps, sampleRate: SR });
      const bus = new AudioBuffer(2, Math.round(seconds * SR), SR);
      const placed = [];

      for (const ev of seq.placed) {
        const buf = this.loadSound(ev.soundId);
        if (!buf) continue;
        const r = renderMotion({
          sound: { id: ev.soundId, audio: buf },
          params: ev.params, sampleRate: SR, style, seed: seed + ev.atSample,
        });
        const d = ev.position.distance;
        const distGain = 1 / (1 + 1.6 * d * d);
        const angle = ((ev.position.pan + 1) * Math.PI) / 4;
        const start = Math.max(0, ev.atSample);
        const len = Math.min(r.audio.length, bus.length - start);
        for (let i = 0; i < len; i++) {
          bus.channels[0][start + i] += r.audio.channels[0][i] * distGain * Math.cos(angle) * Math.SQRT2;
          bus.channels[1][start + i] += r.audio.channels[1][i] * distGain * Math.sin(angle) * Math.SQRT2;
        }
        placed.push({ objectId: ev.objectId, action: ev.action,
                      atFrame: ev.atFrame, atSample: ev.atSample, soundId: ev.soundId });
      }

      if (gainDb) bus.scale(dbToGain(gainDb));
      return { bus, placed, silenced: seq.silenced, refused: seq.refused };
    },

    /** Sum buffers into one master. */
    mix(buffers, seconds) {
      const n = Math.round(seconds * SR);
      const out = new AudioBuffer(2, n, SR);
      for (const b of buffers) {
        if (!b) continue;
        const len = Math.min(b.length, n);
        for (let c = 0; c < 2; c++) {
          const src = b.channels[Math.min(c, b.numberOfChannels - 1)];
          const dst = out.channels[c];
          for (let i = 0; i < len; i++) dst[i] += src[i];
        }
      }
      return out;
    },

    /** Encode a buffer as a WAV byte array. Same encoder as the Node build. */
    exportWav(buf, opts = { bitDepth: 24, float: false, dither: true }) {
      return encodeWav(buf, opts);
    },

    /** WAV as a Blob, ready for download. */
    toBlob(buf, opts) {
      return new Blob([this.exportWav(buf, opts)], { type: "audio/wav" });
    },
  };

  return engine;
}

/**
 * Play an engine buffer through WebAudio.
 *
 * Returns a stop function. The buffer is copied channel by channel; no processing is
 * applied, so what is heard is what the engine produced.
 */
export function play(context, buf) {
  const ab = context.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.channels[c];
    const dst = ab.getChannelData(c);
    for (let i = 0; i < src.length; i++) dst[i] = src[i];
  }
  const node = context.createBufferSource();
  node.buffer = ab;
  node.connect(context.destination);
  node.start();
  return () => { try { node.stop(); } catch { /* already stopped */ } };
}

/** Peak and gated loudness of a buffer, for the workbench readout. */
export function measure(buf) {
  const w = Math.round(0.05 * buf.sampleRate);
  const n = Math.floor(buf.length / w);
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.channels[c];
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  }
  let gated = -Infinity;
  if (n >= 2) {
    const blocks = new Float64Array(n);
    for (let b = 0; b < n; b++) {
      let sum = 0, count = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const ch = buf.channels[c];
        for (let i = b * w; i < (b + 1) * w; i++) { sum += ch[i] * ch[i]; count++; }
      }
      blocks[b] = Math.sqrt(sum / count) + 1e-20;
    }
    const sorted = [...blocks].sort((a, b) => a - b);
    const gate = sorted[Math.floor(sorted.length * 0.9)] * 10 ** (-18 / 20);
    let sum = 0, count = 0;
    for (const v of blocks) if (v >= gate) { sum += v * v; count++; }
    if (count) gated = 20 * Math.log10(Math.sqrt(sum / count) + 1e-20);
  }
  return {
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
    gatedDb: gated,
    samples: buf.length,
    seconds: buf.length / buf.sampleRate,
  };
}
