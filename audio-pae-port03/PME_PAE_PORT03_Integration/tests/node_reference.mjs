#!/usr/bin/env node
/**
 * The same scenario the browser runs, rendered by the original Node engine.
 *
 * If the SHA-256 of the exported WAV matches the browser's, the port is faithful in the
 * strongest sense available: the bytes are the same, not merely the sound. If it does
 * not match, the difference is somewhere and saying so is more useful than claiming a
 * match nobody checked.
 *
 * The scenario is duplicated on purpose rather than shared, so that a bug in a shared
 * helper could not make both sides wrong in the same way.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { AudioBuffer, dbToGain } from "../../core/src/dsp/buffer.js";
import { decodeAudioFile } from "../../core/src/soundbank/decode.js";
import { exportWavBuffer, compose } from "../../core/src/index.js";
import { pitchShift } from "../../core/src/synth/instrument.js";
import { getSoundBank } from "../../core/src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const OUT = join(ROOT, "docs", "node_reference.json");

const SR = 48000;
const SAMPLE_PER_FRAME = 2000;
const bank = getSoundBank();
const foley = JSON.parse(readFileSync(join(ROOT, "soundbank", "foley", "FoleyBank01.json"), "utf8"));

const sha = (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");

function mix(buffers, seconds) {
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
}

function measure(buf) {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.channels[c];
    for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  }
  return { peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity, samples: buf.length };
}

function renderMusic({ seconds, instrument, intensity, seed, targetPeakDb }) {
  const composed = compose({
    style: "wonder", key: "A minor", duration: seconds, seed, intensity,
    instrumentOverride: instrument,
  });
  const n = Math.round(seconds * SR);
  const out = new AudioBuffer(2, n, SR);
  let placed = 0;
  for (const track of composed.tracks ?? []) {
    if (!track.notes?.length) continue;
    let samples;
    try { samples = bank.instrumentSounds(track.instrument, SR); } catch { continue; }
    if (!samples || !samples.length) { throw new Error(`renderMusic: "${track.instrument}" is not in the bank; refusing to drop ${(track.notes||[]).length} note(s)`); }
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
}

function loadSound(id) {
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
  const e = foley.entries.find((x) => x.id === id);
  if (!e) return null;
  const dec = decodeAudioFile(readFileSync(join(ROOT, "soundbank", e.variants[0].file)));
  const tmp = new AudioBuffer(2, dec.length, dec.sampleRate);
  if (dec.numberOfChannels === 1) {
    tmp.channels[0].set(dec.channels[0]);
    tmp.channels[1].set(dec.channels[0]);
  } else {
    tmp.channels[0].set(dec.channels[0]);
    tmp.channels[1].set(dec.channels[1]);
  }
  return tmp;
}

// --------------------------------------------------------------------- run --

const music = renderMusic({ seconds: 3, instrument: "inst_harp", intensity: 0.45,
                            seed: 2024, targetPeakDb: -18 });
const musicBytes = exportWavBuffer(music, { bitDepth: 24 });

const seconds = 3;
const bus = mix([], seconds);
const placed = [];
for (const [frame, id, gainDb] of [[12, "step_wood", 0], [24, "metal_clang", -3],
                                   [48, "door_close", 0]]) {
  const buf = loadSound(id);
  if (!buf) continue;
  const at = frame * SAMPLE_PER_FRAME;
  const len = Math.min(buf.length, bus.length - at);
  const g = Math.pow(10, gainDb / 20);
  for (let c = 0; c < 2; c++) {
    const src = buf.channels[Math.min(c, buf.numberOfChannels - 1)];
    for (let i = 0; i < len; i++) bus.channels[c][at + i] += src[i] * g;
  }
  placed.push({ frame, id, atSample: at, gainDb });
}
const fxBytes = exportWavBuffer(bus, { bitDepth: 24 });

const master = mix([music, bus], seconds);
const masterBytes = exportWavBuffer(master, { bitDepth: 24 });

const result = {
  runtime: "node (core/src, unpatched)",
  renders: {
    music: { samples: music.length, peakDb: Number(measure(music).peakDb.toFixed(4)),
             bytes: musicBytes.length, sha256: sha(musicBytes) },
    effects: { samples: bus.length, peakDb: Number(measure(bus).peakDb.toFixed(4)),
               bytes: fxBytes.length, sha256: sha(fxBytes) },
    master: { samples: master.length, peakDb: Number(measure(master).peakDb.toFixed(4)),
              bytes: masterBytes.length, sha256: sha(masterBytes) },
  },
  events: placed,
};

writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
