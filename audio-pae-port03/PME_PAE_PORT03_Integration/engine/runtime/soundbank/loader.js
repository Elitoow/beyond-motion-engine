/**
 * Browser soundbank loader.
 *
 * The engine's SoundBank takes a synchronous `readFile`, because the mixer and the
 * composer call it in the middle of a render and cannot await. A browser cannot read a
 * file synchronously, so the whole bank is fetched up front and then served from memory.
 *
 * That is a deliberate shape, not a workaround: it keeps the engine's synchronous,
 * deterministic render path exactly as it is on Node, and puts every network operation
 * before the render starts. A render that could await mid-stream would have timing that
 * depends on the network, which is the opposite of a SyncClock.
 */

import { SoundBank } from "./soundbank.js";

/**
 * Kept so the engine's index.js, which imports this name, still links. In the browser
 * there is no default directory to read from: a path is a URL that the caller supplies.
 */
export const DEFAULT_SOUNDBANK_ROOT = "assets";

/**
 * Synchronous loader, which cannot exist in a browser.
 *
 * Exported rather than omitted because index.js imports the name; calling it here would
 * be a programming error, so it says so instead of resolving to undefined and failing
 * somewhere less obvious later.
 */
export function loadSoundBank() {
  throw new Error(
    "loadSoundBank is synchronous and cannot fetch. Use loadSoundBankFromUrl(baseUrl) " +
    "and await it before starting a render.");
}

/**
 * Fetch a manifest and every file it references.
 *
 * @param {string} baseUrl  where manifest.json and the sample paths live
 * @param {object} opts     { manifestPath, onProgress }
 * @returns {Promise<{ bank: SoundBank, files: Map<string, Uint8Array>, manifest: object }>}
 */
export async function loadSoundBankFromUrl(baseUrl, opts = {}) {
  const manifestPath = opts.manifestPath || "manifest.json";
  const base = baseUrl.replace(/\/+$/, "");
  const manifestUrl = `${base}/${manifestPath}`;

  const res = await fetch(manifestUrl);
  if (!res.ok) throw new Error(`manifest fetch failed: ${res.status} ${manifestUrl}`);
  const manifest = await res.json();

  const rels = [];
  for (const s of manifest.sounds || []) {
    for (const v of s.variants || []) rels.push(v.file);
  }
  for (const i of manifest.instruments || []) {
    for (const smp of i.samples || []) rels.push(smp.file);
  }

  const files = new Map();
  let done = 0;
  for (const rel of rels) {
    if (files.has(`${base}/${rel}`)) continue;
    const r = await fetch(`${base}/${rel}`);
    if (!r.ok) throw new Error(`asset fetch failed: ${r.status} ${base}/${rel}`);
    const buf = new Uint8Array(await r.arrayBuffer());
    files.set(`${base}/${rel}`, buf);
    done++;
    if (opts.onProgress) opts.onProgress(done, rels.length);
  }

  const bank = new SoundBank(manifest, {
    // SoundBank builds its cache key as `${root}/${path}`, so root must be the same base
    // string used above or every lookup misses.
    root: base,
    readFile: (p) => {
      const hit = files.get(p);
      if (!hit) {
        // Fail loudly. Returning empty bytes would make a missing sample sound like
        // silence and the render would look successful.
        throw new Error(`asset not preloaded: ${p}`);
      }
      return hit;
    },
  });

  return { bank, files, manifest };
}

/** Fetch a JSON file. */
export async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fetch failed: ${r.status} ${url}`);
  return r.json();
}
