/**
 * Offline renderer: validated project -> stereo audio.
 *
 * Pipeline:
 *   project
 *     -> resolve sources (environment / music / events / tracks)
 *     -> render each source into its mixer bus
 *     -> sum buses, apply reverb send, ducking, limiter
 *     -> analyse and report
 *
 * Determinism: every random choice comes from an Rng seeded from the project
 * seed and a stable label, so the same project renders bit-identically on the
 * same machine and approximately identically across machines (documented).
 */

import { AudioBuffer, dbToGain, clamp } from "../dsp/buffer.js";
import { Rng } from "../dsp/rng.js";
import { Timeline } from "../core/timeline.js";
import { Mixer, BUS_NAMES } from "../mixer/mixer.js";
import { SampledInstrument } from "../synth/instrument.js";
import { compose } from "../composer/composer.js";
import { buildSoundscape } from "../soundscape/soundscape.js";
import { renderBed } from "../synth/beds.js";
import { renderClip, applyDistanceCue, lowpassBuffer } from "./clip.js";
import { validateProject } from "../language/validate.js";
import { analyzeAudio } from "../quality/analyze.js";
import { renderLiving } from "../soundscape/living-engine.js";
import { livingToSpec } from "../language/living.js";

const DISTANCE_WORDS = { near: 0.15, mid: 0.45, far: 0.8 };

function resolveDistance(v, fallback = 0.3) {
  if (typeof v === "number") return clamp(v, 0, 1);
  if (typeof v === "string" && v in DISTANCE_WORDS) return DISTANCE_WORDS[v];
  return fallback;
}

export class Renderer {
  /**
   * @param {import("../soundbank/soundbank.js").SoundBank} soundbank
   * @param {object} opts
   * @param {number} [opts.sampleRate]
   */
  constructor(soundbank, { sampleRate = 48000 } = {}) {
    this.soundbank = soundbank;
    this.sampleRate = sampleRate;
    this._instruments = new Map();
  }

  _instrument(id) {
    if (this._instruments.has(id)) return this._instruments.get(id);
    const samples = this.soundbank.instrumentSounds(id, this.sampleRate);
    const inst = new SampledInstrument({ id, samples, sampleRate: this.sampleRate });
    this._instruments.set(id, inst);
    return inst;
  }

  /**
   * Render a project to audio.
   * @param {object} project validated or raw PAE project
   * @param {object} opts
   * @param {boolean} [opts.stems] return per-bus stems
   * @param {boolean} [opts.analyze] run quality analysis
   * @returns {{audio: AudioBuffer, report: object, stems?: object}}
   */
  render(project, { stems = false, analyze = true, skipValidation = false } = {}) {
    const t0 = Date.now();
    const soundIds = this.soundbank.soundIds();
    const instrumentIds = this.soundbank.instrumentIds();

    if (!skipValidation) {
      const res = validateProject(project, { soundIds, instrumentIds, allowLiving: true });
      if (!res.ok) {
        const err = new Error("Invalid project:\n" + res.errors.map((e) => `  ${e.path}: ${e.message}`).join("\n"));
        err.validation = res;
        throw err;
      }
    }

    const sampleRate = project.sampleRate || this.sampleRate;
    const duration = project.duration;
    const seed = project.seed ?? 0;
    const timeline = new Timeline(sampleRate, project.frameRate || 30, duration);
    const rng = new Rng(seed);
    const length = timeline.length;

    const reverbCfg = {
      roomSize: 0.72, damping: 0.4, width: 1, preDelay: 0.02, wet: 0.24,
    };
    const mixer = new Mixer(sampleRate, length, { reverb: reverbCfg });

    // ---- bus configuration from project.mix ----
    if (project.mix?.buses) {
      for (const [name, cfg] of Object.entries(project.mix.buses)) {
        const bus = mixer.bus(name);
        if (typeof cfg === "number") {
          bus.setGainDb(cfg);
          continue;
        }
        if (cfg.gainDb !== undefined) bus.setGainDb(cfg.gainDb);
        if (cfg.reverb !== undefined) bus.setSend(cfg.reverb);
        if (cfg.pan !== undefined) bus.setPan(cfg.pan);
      }
    }
    if (project.mix?.masterGainDb !== undefined) mixer.masterGainDb = project.mix.masterGainDb;

    const stats = {
      environmentClips: 0, beds: 0, musicNotes: 0, eventClips: 0, trackNotes: 0, trackClips: 0,
    };
    const sources = [];

    // ================= living environment (0.2) =================
    // A user-defined ecosystem. Rendered as its own scene and summed into the
    // ambience bus, so it coexists with music, events and tracks without any of
    // them needing to know how the ambience was produced.
    if (project.living) {
      const livingSpec = livingToSpec(project.living, {
        id: project.living.id || "custom",
        title: project.living.title,
      });
      const livingDuration = Math.min(duration, project.living.duration ?? duration);
      const living = renderLiving(livingSpec, {
        duration: livingDuration,
        seed,
        sampleRate,
        bank: this.soundbank,
        targetDb: project.living.targetDb ?? -22,
      });
      mixer.addToBus("ambience", living.audio, 0, 0, 0);
      stats.livingSources = livingSpec.sources.length;
      stats.livingEvents = living.meta.eventsPlaced;
      sources.push({
        kind: "living",
        id: livingSpec.id,
        title: livingSpec.title,
        sources: livingSpec.sources.length,
        events: living.meta.eventsPlaced,
        eventCounts: living.meta.eventCounts,
        beds: Object.keys(living.meta.beds),
        gaps: living.meta.gaps,
        room: living.meta.room,
        level: living.meta.level,
      });
    }

    // ================= environment =================
    if (project.environment) {
      const e = project.environment;
      const envRng = rng.fork("environment");
      // Provide asset duration info so loops tile correctly.
      const scape = this._buildSoundscape(project, envRng);
      for (const clip of scape.clips) {
        this._renderClipInto(mixer, "ambience", clip, envRng);
        stats.environmentClips++;
      }
      for (const bed of scape.beds) {
        this._renderBedInto(mixer, "ambience", bed, envRng);
        stats.beds++;
      }
      // Reverb for the environment follows perspective.
      mixer.bus("ambience").setSend(scape.meta.reverb);
      sources.push({ kind: "environment", ...scape.meta });
    }

    // ================= music =================
    // One block or several; blocks let a piece evolve without a bespoke function.
    if (project.music) {
      const blocks = Array.isArray(project.music) ? project.music : [project.music];
      const musicRng = rng.fork("music");
      for (let bi = 0; bi < blocks.length; bi++) {
        const m = blocks[bi];
        const start = m.start ?? 0;
        const blockDuration = Math.min(
          m.duration ?? (duration - start),
          duration - start,
        );
        if (blockDuration <= 0) continue;
        const composed = compose({
          style: m.style || "nostalgic",
          key: m.key || "A minor",
          duration: blockDuration,
          intensity: m.intensity ?? 0.5,
          seed: Number(musicRng.nextU64() & 0xffffffffn),
          instrumentOverride: m.instrument || null,
        });
        for (const track of composed.tracks) {
          if (!track.notes || track.notes.length === 0) continue;
          let inst;
          try {
            inst = this._instrument(track.instrument);
          } catch (err) {
            continue;
          }
          const bus = track.bus || "music";
          for (const note of track.notes) {
            const t = note.time + start;
            if (t >= duration) continue;
            const rendered = inst.play(
              { ...note, startSec: t },
              { length, sampleRate, rng: musicRng },
            );
            if (!rendered) continue;
            mixer.addToBus(bus, rendered.audio, rendered.offset / sampleRate,
              (track.gainDb ?? 0), (track.pan ?? 0) + (note.pan || 0));
            stats.musicNotes++;
          }
          if (track.reverb !== undefined) {
            const busObj = mixer.bus(bus);
            busObj.setSend(Math.max(busObj.sendReverb, track.reverb));
          }
        }
        sources.push({
          kind: "music",
          block: bi,
          start,
          style: m.style,
          tempo: composed.meta.tempo,
          scale: composed.meta.scale,
          progression: composed.meta.progression,
          noteCount: composed.meta.noteCount,
        });
      }
    }

    // ================= explicit events =================
    if (project.events?.length) {
      const evRng = rng.fork("events");
      for (const ev of project.events) {
        const meta = this.soundbank.variantMeta(ev.sound, ev.variant ?? 0);
        if (!meta) continue;
        const sample = this.soundbank.loadVariant(ev.sound, ev.variant ?? 0, sampleRate);
        const loop = !!meta.loop;
        const clip = {
          kind: "clip",
          sound: ev.sound,
          variant: ev.variant ?? 0,
          time: ev.time,
          duration: ev.duration ?? meta.duration ?? sample.length / sampleRate,
          gainDb: ev.gainDb ?? 0,
          pan: ev.pan ?? 0,
          distance: resolveDistance(ev.distance, 0.2),
          loop,
          loopStart: loop ? meta.loop?.start ?? 0 : 0,
          loopEnd: loop ? meta.loop?.end ?? null : null,
          fadeIn: 0.005,
          fadeOut: 0.12,
        };
        this._renderClipInto(mixer, "foley", clip, evRng);
        stats.eventClips++;
      }
      sources.push({ kind: "events", count: project.events.length });
    }

    // ================= explicit tracks =================
    if (project.tracks?.length) {
      const trRng = rng.fork("tracks");
      for (const track of project.tracks) {
        const bus = track.bus || "foley";
        if (track.clips?.length) {
          for (const c of track.clips) {
            const meta = this.soundbank.variantMeta(c.sound, 0);
            if (!meta) continue;
            const clip = {
              ...c,
              kind: "clip",
              duration: c.duration,
              gainDb: (c.gainDb ?? 0) + (track.gainDb ?? 0),
              pan: (c.pan ?? 0) + (track.pan ?? 0),
              distance: resolveDistance(c.distance, 0.2),
              loopStart: c.loop ? meta.loop?.start ?? 0 : 0,
              loopEnd: c.loop ? meta.loop?.end ?? null : null,
              fadeIn: c.fadeIn ?? 0.01,
              fadeOut: c.fadeOut ?? 0.15,
            };
            this._renderClipInto(mixer, bus, clip, trRng);
            stats.trackClips++;
          }
        }
        if (track.notes?.length && track.instrument) {
          const inst = this._instrument(track.instrument);
          for (const n of track.notes) {
            const rendered = inst.play(
              { ...n, startSec: n.time },
              { length, sampleRate, rng: trRng },
            );
            if (!rendered) continue;
            mixer.addToBus(bus, rendered.audio, rendered.offset / sampleRate,
              (track.gainDb ?? 0), (track.pan ?? 0) + (n.pan || 0));
            stats.trackNotes++;
          }
        }
        if (track.reverb !== undefined) mixer.bus(bus).setSend(track.reverb);
      }
    }

    // ================= ducking =================
    for (const d of project.mix?.ducking || []) {
      mixer.addDucking({
        triggerBus: d.trigger, targetBus: d.target,
        amountDb: d.amountDb ?? -6, at: d.at, duration: d.duration ?? 1.2,
      });
    }

    // ================= mix =================
    const master = mixer.render({ reverbRng: rng.fork("reverb") });

    // Gain staging toward the reference loudness. Deliberately a constant trim,
    // not compression: the dynamic shape of the piece is preserved.
    const loudnessInfo = mixer.matchLoudness(master, project.master?.targetLufs ?? -18, {
      tolerance: 1.0,
      maxAdjustDb: 12,
    });

    const beforeLimit = mixer.measureTruePeak(master);
    const limitInfo = mixer.limit(master, project.master?.ceilingDb ?? -1.0);
    const afterLimit = mixer.measureTruePeak(master);

    const report = {
      duration: Number((length / sampleRate).toFixed(3)),
      sampleRate,
      seed,
      timeline: {
        frameRate: timeline.frameRate,
        frames: Math.round(duration * timeline.frameRate),
        exactFrameMapping: timeline.exactFrameMapping,
      },
      statistics: stats,
      sources,
      peakBeforeLimitDb: Number.isFinite(beforeLimit.truePeakDb) ? Number(beforeLimit.truePeakDb.toFixed(2)) : -Infinity,
      peakAfterLimitDb: Number.isFinite(afterLimit.truePeakDb) ? Number(afterLimit.truePeakDb.toFixed(2)) : -Infinity,
      loudnessTargeting: loudnessInfo,
      limiter: limitInfo,
      renderMs: 0,
    };

    if (analyze) report.analysis = analyzeAudio(master);

    let stemBuffers = null;
    if (stems) {
      stemBuffers = {};
      // Stems are captured at bus gain, exactly what the master hears from each
      // bus, so an evaluator can compare stems without re-applying gains.
      for (const name of BUS_NAMES) {
        const bus = mixer.bus(name);
        const copy = bus.buffer.clone();
        const g = dbToGain(bus.gainDb);
        if (g !== 1) copy.scale(g);
        stemBuffers[name] = copy;
      }
      stemBuffers.master = master.clone();
    }

    report.renderMs = Date.now() - t0;
    return { audio: master, report, stems: stemBuffers };
  }

  /** Soundscape builder that knows real asset durations and variant counts. */
  _buildSoundscape(project, rng) {
    const e = project.environment;
    const duration = Math.min(project.duration, e.duration ?? project.duration);
    const base = buildSoundscape({
      type: e.type,
      perspective: e.perspective || "exterior",
      intensity: e.intensity ?? 0.5,
      density: e.density ?? 0.5,
      distance: e.distance ?? 0.4,
      movement: e.movement ?? 0.3,
      duration,
      seed: Number(rng.nextU64() & 0xffffffffn),
      startTime: 0,
    });
    // Enrich clips with true asset metadata (duration, variant count, loop points).
    for (const clip of base.clips) {
      if (!this.soundbank.has(clip.sound)) continue;
      const count = this.soundbank.variantCount(clip.sound);
      clip.variant = clip.variant % Math.max(1, count);
      const meta = this.soundbank.variantMeta(clip.sound, clip.variant);
      if (meta) {
        clip.assetDuration = meta.duration;
        if (meta.loop) {
          clip.loopStart = meta.loop.start;
          clip.loopEnd = meta.loop.end;
        }
      }
    }
    return base;
  }

  _renderClipInto(mixer, busName, clip, rng) {
    if (!this.soundbank.has(clip.sound)) return;
    const count = this.soundbank.variantCount(clip.sound);
    const variant = (clip.variant ?? 0) % Math.max(1, count);
    const meta = this.soundbank.variantMeta(clip.sound, variant);
    const sample = this.soundbank.loadVariant(clip.sound, variant, this.sampleRate);

    // Looping is requested per placement. When the asset has detected loop
    // points we use them; otherwise we loop the whole file, which is correct
    // for short designed beds that were authored as seamless loops.
    const loop = !!clip.loop;
    const duration = clip.duration ?? meta?.duration ?? sample.length / this.sampleRate;

    const window = renderClip(sample, {
      duration,
      loop,
      loopStart: clip.loopStart ?? meta?.loop?.start ?? 0,
      loopEnd: clip.loopEnd ?? meta?.loop?.end ?? null,
      fadeIn: clip.fadeIn ?? 0.01,
      fadeOut: clip.fadeOut ?? 0.1,
      gainDb: clip.gainDb ?? 0,
      distance: clip.distance ?? 0,
      lowpass: 20000,
    }, this.sampleRate);

    const startSample = Math.round(clip.time * this.sampleRate);
    if (startSample >= mixer.length) return;
    mixer.addToBus(busName, window, clip.time, 0, clip.pan ?? 0);
  }

  _renderBedInto(mixer, busName, bed, rng) {
    const duration = Math.min(bed.duration, (mixer.length / this.sampleRate) - bed.time);
    if (duration <= 0) return;
    const audio = renderBed(bed.generator, duration, this.sampleRate,
      Number(rng.nextU64() & 0xffffffffn), { movement: bed.movement ?? 0.3 });
    if (bed.lowpass) lowpassBuffer(audio, bed.lowpass, this.sampleRate);
    // Gentle fades so a bed never starts or stops with a click.
    const fi = Math.min(audio.length, Math.round(1.5 * this.sampleRate));
    const fo = Math.min(audio.length, Math.round(2.0 * this.sampleRate));
    for (let c = 0; c < 2; c++) {
      const d = audio.channels[c];
      for (let i = 0; i < fi; i++) d[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fi);
      for (let i = 0; i < fo; i++) d[audio.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fo);
    }
    mixer.addToBus(busName, audio, bed.time, bed.gainDb ?? 0, 0);
  }
}

/**
 * One-shot convenience API.
 * @param {object} project
 * @param {object} opts { soundbank, sampleRate, stems, analyze }
 */
export function renderAudio(project, { soundbank, sampleRate, ...rest } = {}) {
  if (!soundbank) throw new Error("renderAudio requires a soundbank");
  const renderer = new Renderer(soundbank, { sampleRate: sampleRate || project.sampleRate || 48000 });
  return renderer.render(project, rest);
}
