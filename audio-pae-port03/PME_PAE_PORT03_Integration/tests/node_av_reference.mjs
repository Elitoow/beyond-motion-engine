#!/usr/bin/env node
/**
 * The same audiovisual sequences, rendered by the Node engine.
 *
 * Note what is shared and what is not. `av.js` and `examples.js` are imported from the
 * portable directory unchanged — the audiovisual layer is engine-agnostic by design, so
 * the comparison tests that claim as well as the audio. Only the engine object differs:
 * this one is backed by core/src and the filesystem, the browser one by fetch.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { AudioBuffer, dbToGain } from "../../core/src/dsp/buffer.js";
import { decodeAudioFile } from "../../core/src/soundbank/decode.js";
import { exportWavBuffer, compose, getSoundBank } from "../../core/src/index.js";
import { pitchShift } from "../../core/src/synth/instrument.js";

import { renderSequence, exportSequence, SAMPLES_PER_FRAME, frameToSample,
         samplesForFrames } from "../../portable/av.js";
import { MEETING, TAMANHO_DO_PROBLEMA_C } from "../../portable/examples.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..");
const OUT = join(ROOT, "docs", "av_node_reference.json");

const SR = 48000;
const bank = getSoundBank();
const foley = JSON.parse(readFileSync(join(ROOT, "soundbank", "foley", "FoleyBank01.json"), "utf8"));
const sha = (b) => createHash("sha256").update(Buffer.from(b)).digest("hex");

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

const engine = {
  sampleRate: SR,
  renderMusic,
  loadSound,
  mix,
  exportWav: (buf, opts) => exportWavBuffer(buf, opts),
};

const result = {
  runtime: "node (core/src)",
  constants: { samplesPerFrame: SAMPLES_PER_FRAME, frameToSample30: frameToSample(30),
               samples96: samplesForFrames(96), samples576: samplesForFrames(576) },
  examples: {},
};

for (const [key, def] of [["meeting", MEETING], ["tamanho", TAMANHO_DO_PROBLEMA_C]]) {
  const seq = renderSequence(engine, def);
  const bytes = exportSequence(engine, seq, { bitDepth: 24 });
  result.examples[key] = {
    frames: seq.frames,
    seconds: seq.seconds,
    samples: seq.master.length,
    expectedSamples: def.expectedSamples,
    shots: seq.shots,
    events: seq.events,
    cueSheetLength: seq.cueSheet.length,
    editorialIgnored: seq.editorialIgnored.length,
    musicStemSha256: sha(engine.exportWav(seq.stems.music, { bitDepth: 24 })),
    bytes: bytes.length,
    masterSha256: sha(bytes),
  };
  console.log(`${key}: ${seq.master.length} samples, ${bytes.length} bytes, ` +
              `${seq.editorialIgnored.length} editorial ignored`);
}

writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log(`wrote ${OUT}`);
