/**
 * Audio file decoding.
 *
 * Node has no built-in audio decoder, and pulling a native dependency into a
 * browser-first engine is the wrong trade. PAE ships a small, correct WAV
 * reader (PCM 8/16/24/32 + float 32/64, with WAVE_FORMAT_EXTENSIBLE support)
 * and a FLAC reader is intentionally out of scope for 0.1 — the acquisition
 * pipeline converts everything to 16-bit or 24-bit PCM WAV at build time.
 *
 * OGG/MP3 are used only as upstream containers during acquisition; they are
 * converted to WAV by the prepare stage, never decoded at render time.
 */

export class DecodeError extends Error {}

function readAscii(view, offset, length) {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

const WAVE_FORMAT_PCM = 0x0001;
const WAVE_FORMAT_IEEE_FLOAT = 0x0003;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

/**
 * Decode a WAV/RIFF buffer.
 * @param {Uint8Array} bytes
 * @returns {{numberOfChannels:number,length:number,sampleRate:number,channels:Float32Array[]}}
 */
export function decodeWav(bytes) {
  const buf = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  if (buf.length < 44) throw new DecodeError("file too short to be WAV");
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  if (readAscii(view, 0, 4) !== "RIFF" || readAscii(view, 8, 4) !== "WAVE") {
    throw new DecodeError("not a RIFF/WAVE file");
  }

  let offset = 12;
  let fmt = null;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= buf.length) {
    const id = readAscii(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (id === "fmt ") {
      const audioFormat = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const sampleRate = view.getUint32(body + 4, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      let format = audioFormat;
      if (audioFormat === WAVE_FORMAT_EXTENSIBLE) {
        // Sub-format GUID starts at body+24; first 2 bytes carry the real format tag.
        if (size >= 40) format = view.getUint16(body + 24, true);
      }
      fmt = { format, channels, sampleRate, bitsPerSample };
    } else if (id === "data") {
      dataOffset = body;
      dataLength = Math.min(size, buf.length - body);
    } else if (id === "fact") {
      // ignore
    }

    offset = body + size + (size & 1); // chunks are word-aligned
  }

  if (!fmt) throw new DecodeError("WAV missing fmt chunk");
  if (dataOffset < 0) throw new DecodeError("WAV missing data chunk");
  if (fmt.channels < 1 || fmt.channels > 8) throw new DecodeError(`unsupported channel count ${fmt.channels}`);

  const { channels, sampleRate, bitsPerSample, format } = fmt;
  const bytesPerSample = Math.ceil(bitsPerSample / 8);
  const frameCount = Math.floor(dataLength / (bytesPerSample * channels));
  const out = Array.from({ length: channels }, () => new Float32Array(frameCount));

  if (format === WAVE_FORMAT_PCM) {
    if (bitsPerSample === 16) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels * 2;
        for (let c = 0; c < channels; c++) {
          out[c][i] = view.getInt16(base + c * 2, true) / 32768;
        }
      }
    } else if (bitsPerSample === 24) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels * 3;
        for (let c = 0; c < channels; c++) {
          const p = base + c * 3;
          let v = view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getUint8(p + 2) << 16);
          if (v & 0x800000) v |= -0x1000000;
          out[c][i] = v / 8388608;
        }
      }
    } else if (bitsPerSample === 32) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels * 4;
        for (let c = 0; c < channels; c++) {
          out[c][i] = view.getInt32(base + c * 4, true) / 2147483648;
        }
      }
    } else if (bitsPerSample === 8) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels;
        for (let c = 0; c < channels; c++) {
          out[c][i] = (view.getUint8(base + c) - 128) / 128;
        }
      }
    } else {
      throw new DecodeError(`unsupported PCM bit depth ${bitsPerSample}`);
    }
  } else if (format === WAVE_FORMAT_IEEE_FLOAT) {
    if (bitsPerSample === 32) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels * 4;
        for (let c = 0; c < channels; c++) out[c][i] = view.getFloat32(base + c * 4, true);
      }
    } else if (bitsPerSample === 64) {
      for (let i = 0; i < frameCount; i++) {
        const base = dataOffset + i * channels * 8;
        for (let c = 0; c < channels; c++) out[c][i] = view.getFloat64(base + c * 8, true);
      }
    } else {
      throw new DecodeError(`unsupported float bit depth ${bitsPerSample}`);
    }
  } else {
    throw new DecodeError(`unsupported WAV format tag 0x${format.toString(16)}`);
  }

  return { numberOfChannels: channels, length: frameCount, sampleRate, channels: out };
}

/**
 * Decode supported containers. Only WAV is supported at render time by design:
 * compressed formats are normalised during asset preparation.
 */
export function decodeAudioFile(bytes) {
  const buf = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  if (buf.length >= 4) {
    const magic = readAscii(new DataView(buf.buffer, buf.byteOffset, 4), 0, 4);
    if (magic === "RIFF") return decodeWav(buf);
    if (magic === "fLaC") throw new DecodeError("FLAC must be converted to WAV during asset preparation");
    if (magic === "OggS") throw new DecodeError("OGG must be converted to WAV during asset preparation");
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) throw new DecodeError("MP3 must be converted to WAV during asset preparation");
  }
  throw new DecodeError("unrecognised audio container");
}
