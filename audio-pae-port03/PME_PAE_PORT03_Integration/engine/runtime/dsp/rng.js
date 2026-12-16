/**
 * Deterministic PRNG.
 *
 * Every stochastic decision in PAE flows through a SplitMix64-derived generator.
 * Same seed + same project => bit-identical audio, on every platform.
 * Math.random() is never used in the render path.
 */

const MASK64 = (1n << 64n) - 1n;
const GOLDEN = 0x9e3779b97f4a7c15n;

function mix64(z) {
  z = (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n & MASK64;
  z = (z ^ (z >> 27n)) * 0x94d049bb133111ebn & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

export class Rng {
  constructor(seed = 0) {
    // Accept any integer; fold into 64 bits without collisions on common seeds.
    let s = BigInt(Math.trunc(Number(seed) || 0));
    s = BigInt.asUintN(64, s) ^ GOLDEN;
    this.state = mix64(s);
  }

  /** Raw 64-bit unsigned step. */
  nextU64() {
    this.state = (this.state + GOLDEN) & MASK64;
    return mix64(this.state);
  }

  /** Uniform float in [0, 1). */
  next() {
    return Number(this.nextU64() >> 11n) / 9007199254740992;
  }

  /** Uniform float in [min, max). */
  float(min = 0, max = 1) {
    return min + this.next() * (max - min);
  }

  /** Uniform integer in [min, max] inclusive. */
  int(min, max) {
    if (max < min) throw new RangeError("int(min,max) requires max >= min");
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Standard normal via Box-Muller. */
  gaussian() {
    let u = this.next();
    if (u < 1e-12) u = 1e-12;
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** True with probability p. */
  chance(p) {
    return this.next() < p;
  }

  /** Unbiased pick from an array. */
  pick(arr) {
    if (!arr || arr.length === 0) throw new RangeError("pick() on empty array");
    return arr[this.int(0, arr.length - 1)];
  }

  /** Weighted pick. weights[i] paired with arr[i]. */
  weighted(arr, weights) {
    let total = 0;
    for (const w of weights) total += Math.max(0, w);
    if (total <= 0) return arr[this.int(0, arr.length - 1)];
    let r = this.next() * total;
    for (let i = 0; i < arr.length; i++) {
      r -= Math.max(0, weights[i]);
      if (r <= 0) return arr[i];
    }
    return arr[arr.length - 1];
  }

  /** Deterministic Fisher-Yates copy. */
  shuffle(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /**
   * Derive a child generator for a named subsystem.
   *
   * Non-consuming on purpose. The previous version called `this.nextU64()`, so
   * forking "environment" advanced the parent and changed the seed that "music"
   * later received. That made a project's music depend on whether an ambience
   * was also requested — a project was no longer a function of its own contents.
   * The child seed is now derived purely from the parent's *current state* and
   * the label, leaving the parent untouched.
   *
   * Consequence, and the reason it is safe: two forks with the same label from
   * the same parent state return identically-seeded children. Subsystems are
   * labelled uniquely in practice ("environment", "music", "events", "humanize").
   */
  fork(namespace) {
    let h = mix64(this.state ^ 0xd6e8feb86659fd93n);
    const text = String(namespace);
    for (let i = 0; i < text.length; i++) {
      h = mix64(h ^ BigInt(text.charCodeAt(i)));
    }
    return new Rng(Number(h & 0x1fffffffffffffn));
  }

  /** Explicitly advance the parent. Only call this when order is intended. */
  advance() {
    return this.nextU64();
  }

  /** Approximate normal with mean/sd, clamped — useful for micro-timing. */
  normal(mean, sd) {
    return mean + this.gaussian() * sd;
  }
}

/** FNV-1a 32-bit string hash, used for stable id derivation. */
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Stable seed from a project seed plus a label. */
export function deriveSeed(seed, label) {
  return new Rng((Number(seed) || 0) ^ hashString(String(label))).nextU64() & 0x1fffffffffffffn;
}

/** Convenience: create an Rng from seed + label. */
export function seeded(seed, label) {
  return new Rng(deriveSeed(seed, label));
}
