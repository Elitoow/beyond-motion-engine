#!/usr/bin/env python3
"""
Build the portable (browser) runtime.

The audit found that the audio engine is almost entirely portable already: DSP, mixer,
composer, expressive layer, synth and the soundscape logic import nothing from Node.
Only five files touch the system, and three of those are I/O adapters.

So this does not rewrite the engine. It copies core/src verbatim and patches exactly the
seams where Node is used, which keeps the fidelity the mission asks for: the same mixer,
the same operators, the same SyncClock, the same composer — not a port of them.

Seams, and nothing else:

  soundbank/soundbank.js   node:path `sep`             -> "/"
  core/wav.js              node:crypto randomUUID      -> removed (unused)
                           Buffer.from(...)            -> Uint8Array
  soundbank/loader.js      node:fs readFileSync        -> replaced by a fetch loader
  soundscape/field-bed.js  node:fs readFileSync        -> replaced by a fetch loader
  asset/resolver.js        node:fs/crypto              -> not shipped; it is a
                                                          Node-side tool, imported by
                                                          no runtime module

Every other file is copied byte for byte, and the build verifies that.
"""

import hashlib
import json
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "core", "src")
OUT = os.path.join(ROOT, "portable")
RUNTIME = os.path.join(OUT, "runtime")
ASSETS = os.path.join(OUT, "assets")

# Files replaced wholesale, not patched.
REPLACED = {
    "soundbank/loader.js",
}
# Files that do not travel: Node-side tools nothing imports at runtime.
EXCLUDED = {
    "asset/resolver.js",
}

# The portable field-bed loader takes its manifest and reader by injection, because there
# is no filesystem to read them from. The DSP in the same file is untouched.
FIELD_LOADER = '''export function loadFieldBank({ root = "", manifest, readFile } = {}) {
  // Browser build: no filesystem. The caller supplies the parsed manifest and a reader
  // backed by whatever it preloaded. This is the only part of this file that differs
  // from the Node build; renderFieldBed and applyFieldDistance below are unchanged.
  if (!manifest) throw new Error("portable loadFieldBank requires a manifest");
  if (!readFile) throw new Error("portable loadFieldBank requires a readFile");
  return new FieldBank(manifest, { root, readFile });
}
'''

PATCHES = [
    (
        "soundbank/soundbank.js",
        [
            (r'import \{ sep \} from "node:path";\n', ""),
            (r'\$\{this\.root\}\$\{sep\}\$\{rel\.split\("/"\)\.join\(sep\)\}',
             '${this.root}/${rel}'),
        ],
    ),
    (
        "core/wav.js",
        [
            (r'import \{ randomUUID \} from "node:crypto";\n', ""),
            (r"return Buffer\.from\(encodeWav\(buffer, opts\)\);",
             "return encodeWav(buffer, opts);"),
        ],
    ),
    (
        "soundscape/field-bed.js",
        [
            (r'import \{ readFileSync, existsSync \} from "node:fs";\n', ""),
            (r'import \{ join, dirname, sep \} from "node:path";\n', ""),
            (r'import \{ fileURLToPath \} from "node:url";\n', ""),
            (r"const __dirname = dirname\(fileURLToPath\(import\.meta\.url\)\);\n\n", ""),
            (r'export const DEFAULT_FIELD_ROOT = [^;]+;',
             'export const DEFAULT_FIELD_ROOT = "";'),
            (r'\$\{this\.root\}\$\{sep\}\$\{rel\.split\("/"\)\.join\(sep\)\}',
             '${this.root}/${rel}'),
            (r"export function loadFieldBank\([\s\S]*?\n\}\n", FIELD_LOADER),
        ],
    ),
]


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


def main():
    if os.path.isdir(RUNTIME):
        shutil.rmtree(RUNTIME)
    os.makedirs(RUNTIME, exist_ok=True)
    os.makedirs(ASSETS, exist_ok=True)

    copied = 0
    patched = 0
    replaced = 0
    untouched = []

    for dirpath, dirnames, filenames in os.walk(SRC):
        dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git")]
        for name in filenames:
            if not name.endswith(".js"):
                continue
            src = os.path.join(dirpath, name)
            rel = os.path.relpath(src, SRC).replace("\\", "/")
            if rel in EXCLUDED:
                continue
            dst = os.path.join(RUNTIME, rel.replace("/", os.sep))
            os.makedirs(os.path.dirname(dst), exist_ok=True)

            if rel in REPLACED:
                override = os.path.join(ROOT, "tools", "portable", "browser", rel)
                if not os.path.exists(override):
                    raise SystemExit(f"missing browser override for {rel}")
                shutil.copyfile(override, dst)
                replaced += 1
                continue

            with open(src, encoding="utf-8") as f:
                text = f.read()

            hit = False
            for pattern, repl in dict(PATCHES).get(rel, []):
                new = re.sub(pattern, repl, text)
                if new != text:
                    hit = True
                    text = new
            if hit:
                patched += 1
                with open(dst, "w", encoding="utf-8", newline="\n") as f:
                    f.write(text)
            else:
                shutil.copyfile(src, dst)
                copied += 1
                untouched.append(rel)

    # ---- verify the untouched files are byte-identical ------------------
    mismatches = []
    for rel in untouched:
        a = sha(os.path.join(SRC, rel.replace("/", os.sep)))
        b = sha(os.path.join(RUNTIME, rel.replace("/", os.sep)))
        if a != b:
            mismatches.append(rel)

    print(f"portable runtime -> {RUNTIME}")
    print(f"  copied verbatim      {copied}")
    print(f"  patched at the seam  {patched}")
    print(f"  replaced wholesale   {replaced}")
    print(f"  excluded (Node only) {len(EXCLUDED)}")
    print(f"  byte-identical check {len(untouched) - len(mismatches)}/{len(untouched)}")
    if mismatches:
        print("  MISMATCH:", mismatches)

    # ---- minimal assets -------------------------------------------------
    build_assets()

    # ---- record what the build did --------------------------------------
    with open(os.path.join(OUT, "BUILD.json"), "w", encoding="utf-8") as f:
        json.dump({
            "runtime": "PAE portable",
            "source": "core/src",
            "copiedVerbatim": copied,
            "patchedAtSeam": [p[0] for p in PATCHES],
            "replacedWholesale": sorted(REPLACED),
            "excluded": sorted(EXCLUDED),
            "untouchedHashMatches": len(untouched) - len(mismatches),
            "untouchedTotal": len(untouched),
            "note": "The engine is the original. Only I/O seams differ.",
        }, f, indent=1)

    if mismatches:
        raise SystemExit(1)


def build_assets():
    """
    Copy only what the demo uses, with filtered manifests.

    The mission is explicit that the creative distribution must not carry the historical
    evidence, and equally explicit that it must carry real banks rather than a
    substitute. So this copies the instrument and foley samples the demo names, and
    nothing else.
    """
    sb = os.path.join(ROOT, "soundbank")
    manifest = json.load(open(os.path.join(sb, "manifest.json"), encoding="utf-8-sig"))
    foley = json.load(open(os.path.join(sb, "foley", "FoleyBank01.json"),
                           encoding="utf-8-sig"))

    # One instrument and a handful of foley entries: enough to prove music, effects and
    # mixing without shipping a library.
    # Every instrument the shipped examples compose with. `inst_percussion` was missing
    # here, and the renderer's `continue` turned that into two silently dropped notes —
    # which is what made the 24 s sequence differ from Node by 4% of its samples. A
    # distribution that omits an instrument a production uses is not smaller, it is wrong.
    KEEP_INSTRUMENTS = ["inst_harp", "inst_percussion"]
    KEEP_FOLEY = ["step_wood", "metal_clang", "door_close", "cloth_rustle"]
    KEEP_SOUNDS = ["button_click"]

    os.makedirs(os.path.join(ASSETS, "prepared"), exist_ok=True)
    os.makedirs(os.path.join(ASSETS, "foley"), exist_ok=True)

    def copy(rel):
        src = os.path.join(sb, rel.replace("/", os.sep))
        if not os.path.exists(src):
            return None
        dst = os.path.join(ASSETS, rel.replace("/", os.sep))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copyfile(src, dst)
        return os.path.getsize(src)

    total = 0
    kept_inst = []
    for inst in manifest.get("instruments", []):
        if inst["id"] not in KEEP_INSTRUMENTS:
            continue
        kept = {**inst, "samples": []}
        for smp in inst.get("samples", []):
            n = copy(smp["file"])
            if n:
                kept["samples"].append({k: v for k, v in smp.items() if k != "web_file"})
                total += n
        kept_inst.append(kept)

    kept_sounds = []
    for s in manifest.get("sounds", []):
        if s["id"] not in KEEP_SOUNDS and s["id"] not in KEEP_FOLEY:
            continue
        variants = []
        for v in s.get("variants", []):
            if copy(v["file"]):
                variants.append(v)
        if variants:
            kept_sounds.append({**s, "variants": variants})

    kept_foley = []
    for e in foley.get("entries", []):
        if e["id"] not in KEEP_FOLEY:
            continue
        variants = []
        for v in e.get("variants", []):
            f = v.get("file", "")
            if not f.startswith("prepared/") and not f.startswith("foley/"):
                continue
            # foley/raw files live under soundbank/foley/, the rest under soundbank/.
            rel = f
            if copy(rel):
                variants.append(v)
        if variants:
            kept_foley.append({**e, "variants": variants})

    for name, obj in [
        ("manifest.json", {"version": manifest.get("version", "?"), "sounds": kept_sounds,
                           "instruments": kept_inst}),
        ("foley/FoleyBank01.json", {**foley, "entries": kept_foley}),
    ]:
        p = os.path.join(ASSETS, name.replace("/", os.sep))
        os.makedirs(os.path.dirname(p), exist_ok=True)
        json.dump(obj, open(p, "w", encoding="utf-8"), indent=1, ensure_ascii=False)

    size = sum(os.path.getsize(os.path.join(dp, n))
               for dp, _, fs in os.walk(ASSETS) for n in fs)
    print(f"  assets: instrument(s) {[i['id'] for i in kept_inst]}, "
          f"{len(kept_foley)} foley entries, {size/1e6:.2f} MB")


if __name__ == "__main__":
    main()
