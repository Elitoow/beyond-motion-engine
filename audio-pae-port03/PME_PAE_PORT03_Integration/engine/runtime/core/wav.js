/**
 * WAV encoding (and RIFF assembly) used by the renderer and the CLI.
 *
 * Supports 16-bit PCM (delivery), 24-bit PCM (masters), and 32-bit float
 * (interchange). The encoder is deliberately strict: it refuses non-finite
 * samples instead of writing a file that only looks valid.
 */

import { Rng } from "../dsp/rng.js";

const FORMAT_PCM = 0x0001;
const FORMAT_FLOAT = 0x0003;

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/**
 * Encode an AudioBuffer to a WAV file as a Uint8Array.
 *
 * Dither is seeded and therefore reproducible. This matters: with an unseeded
 * Math.random() the encoder produced a byte-different file on every run even
 * though the PCM was identical, which made "deterministic" false as a statement
 * about delivered artefacts. A fixed default seed keeps repeat exports of the
 * same audio byte-identical.
 *
 * @param {import("../dsp/buffer.js").AudioBuffer} buffer
 * @param {object} opts
 * @param {16|24|32} opts.bitDepth  32 implies IEEE float
 * @param {boolean} opts.float
 * @param {boolean} opts.dither   apply TPDF dither for 16/24-bit
 * @param {number} opts.ditherSeed seed for the dither generator
 */
export function encodeWav(buffer, { bitDepth = 24, float = false, dither = true, ditherSeed = 0x504145 } = {}) {
  const { numberOfChannels, length, sampleRate } = buffer;
  if (float) bitDepth = 32;
  if (![16, 24, 32].includes(bitDepth)) throw new RangeError("bitDepth must be 16, 24 or 32");

  const bytesPerSample = bitDepth / 8;
  const dataBytes = length * numberOfChannels * bytesPerSample;
  const headerBytes = 44;
  const out = new Uint8Array(headerBytes + dataBytes);
  const view = new DataView(out.buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? FORMAT_FLOAT : FORMAT_PCM, true);
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numberOfChannels * bytesPerSample, true);
  view.setUint16(32, numberOfChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  // TPDF dither only helps when an actual quantisation step exists.
  const ditherAmp = dither && !float ? 1 / (1 << (bitDepth - 1)) : 0;
  const ditherRng = ditherAmp ? new Rng(ditherSeed) : null;
  let offset = headerBytes;

  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numberOfChannels; c++) {
      let v = buffer.channels[c][i];
      if (!Number.isFinite(v)) throw new Error(`non-finite sample at frame ${i}, channel ${c}`);
      if (!float) {
        if (ditherRng) {
          // Two independent uniforms sum to a triangular distribution.
          const r1 = ditherRng.float(-0.5, 0.5);
          const r2 = ditherRng.float(-0.5, 0.5);
          v += (r1 + r2) * ditherAmp;
        }
        v = v < -1 ? -1 : v > 1 ? 1 : v;
      }
      if (bitDepth === 16) {
        view.setInt16(offset, Math.round(v * 32767), true);
        offset += 2;
      } else if (bitDepth === 24) {
        const s = Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607)));
        view.setUint8(offset, s & 0xff);
        view.setUint8(offset + 1, (s >> 8) & 0xff);
        view.setUint8(offset + 2, (s >> 16) & 0xff);
        offset += 3;
      } else {
        view.setFloat32(offset, v, true);
        offset += 4;
      }
    }
  }
  return out;
}

/** Convenience wrapper returning a Node Buffer. */
export function encodeWavBuffer(buffer, opts) {
  return encodeWav(buffer, opts);
}
