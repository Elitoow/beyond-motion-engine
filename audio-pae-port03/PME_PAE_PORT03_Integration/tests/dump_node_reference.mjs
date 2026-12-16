#!/usr/bin/env node
/**
 * Dump the Node render as raw float32 so the browser can diff it sample by sample.
 *
 * The browser cannot write a file under `--dump-dom`, so the comparison has to happen in
 * the browser: it fetches these, compares against its own render, and reports the
 * statistics. That keeps the measurement where both signals actually exist.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { AudioBuffer, dbToGain } from "../../core/src/dsp/buffer.js";
import { decodeAudioFile } from "../../core/src/soundbank/decode.js";
import { exportWavBuffer, compose, getSoundBank } from "../../core/src/index.js";
import { pitchShift } from "../../core/src/synth/instrument.js";
import { renderSequence } from "../../portable/av.js";
import { TAMANHO_DO_PROBLEMA_C, MEETING } from "../../portable/examples.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const REF = join(ROOT, "portable", "reference");
mkdirSync(REF, { recursive: true });

const SR = 48000;
const bank = getSoundBank();
const foley = JSON.parse(readFileSync(join(ROOT, "soundbank", "foley", "FoleyBank01.json"), "utf8"));
const sha = (b) => createHash("sha256").update(Buffer.from(b)).digest("hex");

function renderMusic({ seconds, instrument, intensity, seed, targetPeakDb }) {
  const composed = compose({ style: "wonder", key: "A minor", duration: seconds, seed,
    intensity, instrumentOverride: instrument });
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
  const w = Math.round(0.05 * buf.sampleRate);
  const n = Math.floor(buf.length / w);
  const blocks = new Float64Array(n);
  for (let b = 0; b < n; b++) {
    let s = 0, k = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.channels[c];
      for (let i = b * w; i < (b + 1) * w; i++) { s += ch[i] * ch[i]; k++; }
    }
    blocks[b] = Math.sqrt(s / k) + 1e-20;
  }
  const sorted = [...blocks].sort((a, b) => a - b);
  const gate = sorted[Math.floor(sorted.length * 0.9)] * 10 ** (-18 / 20);
  let s = 0, k = 0;
  for (const v of blocks) if (v >= gate) { s += v * v; k++; }
  return { peakDb: peak > 0 ? 20 * Math.log10(peak) : -Infinity,
           gatedDb: k ? 20 * Math.log10(Math.sqrt(s / k) + 1e-20) : -Infinity };
}

const engine = { sampleRate: SR, renderMusic, loadSound, mix,
                 exportWav: (b, o) => exportWavBuffer(b, o) };

const meta = { runtime: "node (core/src)", stems: {} };

function dumpStem(name, buf) {
  // Planar interleaved-by-channel float32, so the browser can index without parsing.
  const n = buf.length;
  const out = new Float32Array(n * buf.numberOfChannels);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.channels[c];
    for (let i = 0; i < n; i++) out[c * n + i] = ch[i];
  }
  const p = join(REF, `${name}.f32`);
  writeFileSync(p, Buffer.from(out.buffer));
  const m = measure(buf);
  const wav = engine.exportWav(buf, { bitDepth: 24 });
  meta.stems[name] = { samples: n, channels: buf.numberOfChannels,
                       peakDb: Number(m.peakDb.toFixed(4)),
                       gatedDb: Number(m.gatedDb.toFixed(4)),
                       wavBytes: wav.length, wavSha256: sha(wav) };
}

for (const [key, def] of [["meeting", MEETING], ["tamanho", TAMANHO_DO_PROBLEMA_C]]) {
  const seq = renderSequence(engine, def);
  dumpStem(`${key}_music`, seq.stems.music);
  dumpStem(`${key}_effects`, seq.stems.effects);
  dumpStem(`${key}_master`, seq.master);
  meta.stems[`${key}_info`] = { frames: seq.frames, samples: seq.master.length,
                                expected: def.expectedSamples };
  console.log(`${key}: dumped ${seq.master.length} samples across 3 stems`);
}

writeFileSync(join(REF, "meta.json"), JSON.stringify(meta, null, 1));
console.log(`wrote ${REF}`);
