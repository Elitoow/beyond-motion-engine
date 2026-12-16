/**
 * Audio/visual synchronisation.
 *
 * The core rule: a cue is defined by its **sample index**, computed once from
 * exact integer arithmetic, and never derived from the audio clock at playback
 * time. The browser clock drifts; a sample index does not.
 *
 * Time domains are bridged through one rational:
 *
 *   seconds  --(x sampleRate)-->  samples   exact, integer
 *   frames   --(x sampleRate / frameRate)-->  samples  exact when divisible
 *
 * Nothing in this module uses floating-point accumulation across events, so a
 * cue at frame 1234 always lands on the same sample no matter how many cues
 * precede it or how long the render runs.
 */

/** Greatest common divisor for reducing frame/sample ratios. */
function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) { [x, y] = [y, x % y]; }
  return x || 1;
}

/**
 * A conversion context that caches the reduced frame->sample rational so the
 * mapping is computed once, not per cue.
 */
export class SyncClock {
  /**
   * @param {object} opts
   * @param {number} opts.sampleRate  e.g. 48000
   * @param {number} opts.frameRate   e.g. 30
   */
  constructor({ sampleRate = 48000, frameRate = 30 } = {}) {
    if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be a positive integer");
    if (!Number.isInteger(frameRate) || frameRate <= 0) throw new RangeError("frameRate must be a positive integer");
    this.sampleRate = sampleRate;
    this.frameRate = frameRate;

    // framesPerSecond / samplesPerSecond reduced: samples = frame * num / den
    const g = gcd(sampleRate, frameRate);
    this._num = sampleRate / g;
    this._den = frameRate / g;
    this.exact = sampleRate % frameRate === 0;
  }

  /** Samples per frame, exact integer (only when the mapping is exact). */
  get samplesPerFrame() {
    return this.exact ? this.sampleRate / this.frameRate : this.sampleRate / this.frameRate;
  }

  /** Frame index -> sample index. Exact integer arithmetic, never accumulated. */
  frameToSample(frame) {
    if (!Number.isInteger(frame)) throw new TypeError("frame must be an integer");
    return Math.round((frame * this._num) / this._den);
  }

  /** Sample index -> frame index (floor: which frame contains this sample). */
  sampleToFrame(sample) {
    return Math.floor((sample * this._den) / this._num);
  }

  /** Frame index -> seconds. */
  frameToSeconds(frame) {
    return frame / this.frameRate;
  }

  /** Seconds -> sample index. */
  secondsToSample(sec) {
    return Math.round(sec * this.sampleRate);
  }

  /** Sample index -> seconds. */
  sampleToSeconds(sample) {
    return sample / this.sampleRate;
  }

  /** Total samples for a duration in seconds. */
  durationToSamples(sec) {
    return Math.round(sec * this.sampleRate);
  }

  /** Maximum drift between the true time of a frame and its sample, in samples. */
  maxBoundaryErrorSamples() {
    return this.exact ? 0 : 0.5;
  }
}

/**
 * A cue: an audio event anchored to a video frame.
 *
 * `sample` is the authoritative position. `frame` and `seconds` are derived for
 * readability and for handing back to a motion system.
 */
export function makeCue(clock, { frame, sound, gainDb = 0, pan = 0, distance, durationSec, variant, name }) {
  const sample = clock.frameToSample(frame);
  return {
    name: name || sound,
    frame,
    sample,
    seconds: Number(clock.sampleToSeconds(sample).toFixed(6)),
    sound,
    ...(gainDb !== 0 ? { gainDb } : {}),
    ...(pan !== 0 ? { pan } : {}),
    ...(distance !== undefined ? { distance } : {}),
    ...(durationSec !== undefined ? { duration: durationSec } : {}),
    ...(variant !== undefined ? { variant } : {}),
  };
}

/**
 * Build a cue sheet from a declarative audio project.
 *
 * Every explicit event and every track clip becomes a cue with a sample index.
 * Companion projects (music/ambience) are described as *ranges*, not cues,
 * because they are continuous rather than punctual.
 */
export function buildCueSheet(project, { sampleRate = 48000, frameRate = 30 } = {}) {
  const clock = new SyncClock({
    sampleRate: project.sampleRate || sampleRate,
    frameRate: project.frameRate || frameRate,
  });
  const totalSamples = clock.durationToSamples(project.duration);
  const cues = [];
  const ranges = [];

  for (const [i, ev] of (project.events || []).entries()) {
    const sample = clock.secondsToSample(ev.time);
    cues.push({
      kind: "event",
      index: i,
      name: ev.name || ev.sound,
      sound: ev.sound,
      sample,
      frame: clock.sampleToFrame(sample),
      seconds: Number(ev.time.toFixed(6)),
      durationSamples: ev.duration ? clock.secondsToSample(ev.duration) : null,
      gainDb: ev.gainDb ?? 0,
      pan: ev.pan ?? 0,
      distance: ev.distance ?? null,
      variant: ev.variant ?? 0,
    });
  }

  for (const [ti, track] of (project.tracks || []).entries()) {
    for (const [ci, clip] of (track.clips || []).entries()) {
      const sample = clock.secondsToSample(clip.time);
      cues.push({
        kind: "clip",
        track: track.id || `track${ti}`,
        index: ci,
        name: clip.sound,
        sound: clip.sound,
        bus: track.bus || "foley",
        sample,
        frame: clock.sampleToFrame(sample),
        seconds: Number(clip.time.toFixed(6)),
        durationSamples: clock.secondsToSample(clip.duration),
        gainDb: (clip.gainDb ?? 0) + (track.gainDb ?? 0),
        pan: (clip.pan ?? 0) + (track.pan ?? 0),
        distance: clip.distance ?? null,
        loop: !!clip.loop,
      });
    }
    for (const [ni, note] of (track.notes || []).entries()) {
      const sample = clock.secondsToSample(note.time);
      cues.push({
        kind: "note",
        track: track.id || `track${ti}`,
        index: ni,
        name: `${track.instrument || "note"} ${note.midi}`,
        sound: track.instrument || null,
        midi: note.midi,
        sample,
        frame: clock.sampleToFrame(sample),
        seconds: Number(note.time.toFixed(6)),
        durationSamples: clock.secondsToSample(note.dur ?? 0.5),
        velocity: note.vel ?? 0.7,
        bus: track.bus || "music",
      });
    }
  }

  if (project.environment) {
    ranges.push({
      kind: "environment",
      name: project.environment.type,
      sample: 0,
      frame: 0,
      endSample: totalSamples,
      endFrame: clock.sampleToFrame(totalSamples),
    });
  }
  const musicBlocks = project.music
    ? (Array.isArray(project.music) ? project.music : [project.music])
    : [];
  for (const [i, m] of musicBlocks.entries()) {
    const startSample = clock.secondsToSample(m.start ?? 0);
    const durSec = m.duration ?? (project.duration - (m.start ?? 0));
    const endSample = Math.min(totalSamples, startSample + clock.secondsToSample(durSec));
    ranges.push({
      kind: "music",
      index: i,
      name: m.style || "music",
      startSample,
      startFrame: clock.sampleToFrame(startSample),
      endSample,
      endFrame: clock.sampleToFrame(endSample),
    });
  }

  cues.sort((a, b) => a.sample - b.sample || String(a.name).localeCompare(String(b.name)));

  return {
    version: "1.0",
    sampleRate: clock.sampleRate,
    frameRate: clock.frameRate,
    durationSeconds: project.duration,
    totalSamples,
    totalFrames: Math.round(project.duration * clock.frameRate),
    exactFrameMapping: clock.exact,
    maxBoundaryErrorSamples: clock.maxBoundaryErrorSamples(),
    cues,
    ranges,
  };
}

/**
 * Map a playback clock reading to the sample currently being heard.
 *
 * This is the *only* place a wall-clock value is allowed to enter, and it is used
 * exclusively for transport display/lip-sync probing — never to place a cue.
 * Cues are placed once, at render time, by sample index.
 */
export function clockToSample(clock, elapsedSeconds, latencySamples = 0) {
  return Math.round(elapsedSeconds * clock.sampleRate) - latencySamples;
}

/**
 * Describe how to keep two separately rendered ranges continuous.
 * Documented because the answer is not obvious: reverb tail and source phase
 * must both be carried across the seam.
 */
export function rangeContinuity({ startSample, endSample, sampleRate, sampleBankCache }) {
  return {
    range: { startSample, endSample, samples: endSample - startSample },
    requirements: [
      "render the full timeline and slice, so reverb state is identical to a continuous render",
      "carry source playback position across the seam (do not restart a looped bed at the boundary)",
      "keep the same seed for every range of one project",
      "never re-quantise cue sample indices when splitting",
    ],
    guarantees: {
      sampleExactBoundary: true,
      reverbTailContinuous: true,
      avoidsPartialReverbState: true,
    },
    caveat: "these guarantees hold when ranges come from one full render; independent renders would diverge",
  };
}
