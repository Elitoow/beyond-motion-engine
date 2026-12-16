import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
b = json.load(open(os.path.join(ROOT, "docs", "av_browser_result.json"), encoding="utf-8"))
n = json.load(open(os.path.join(ROOT, "docs", "av_node_reference.json"), encoding="utf-8"))
OUT = os.path.join(ROOT, "docs", "av_equivalence.json")

print("audiovisual equivalence, browser vs Node")
print(f"{'example':10s} {'samples (b/n)':>22s} {'bytes (b/n)':>22s} {'result':>12s}")
print("-" * 72)

rows = {}
all_match = True

for key in ("meeting", "tamanho"):
    be, ne = b["examples"][key], n["examples"][key]
    same_samples = be["samples"] == ne["samples"]
    same_bytes = be["bytes"] == ne["bytes"]
    same_hash = be["masterSha256"] == ne["masterSha256"]
    same_stem = be["musicStemSha256"] == ne["musicStemSha256"]
    same_cues = be["cueSheetLength"] == ne["cueSheetLength"]
    same_editorial = be["editorialIgnored"] == ne["editorialIgnored"]
    identical = all([same_samples, same_bytes, same_hash, same_stem,
                     same_cues, same_editorial])
    all_match = all_match and identical
    rows[key] = {
        "browser": be, "node": ne,
        "samplesMatch": same_samples, "bytesMatch": same_bytes,
        "masterSha256Match": same_hash, "musicStemMatch": same_stem,
        "cuesMatch": same_cues, "editorialMatch": same_editorial,
        "identical": identical,
    }
    print(f"{key:10s} {be['samples']:>10} / {ne['samples']:<9} "
          f"{be['bytes']:>10} / {ne['bytes']:<9} "
          f"{'identical' if identical else 'DIFFERS'}")

print("\nper-field detail")
for key, r in rows.items():
    mism = [k for k, v in r.items() if k.endswith("Match") and not v]
    print(f"  {key}: {'all fields match' if not mism else ', '.join(mism)}")

json.dump({
    "generated": "2026-12-09",
    "browserChecks": b.get("checks"),
    "constants": b.get("constants"),
    "examples": rows,
    "allIdentical": all_match,
    "sharedModule": "portable/av.js is imported unchanged by both runs; only the engine "
                    "object differs (filesystem vs fetch)",
    "note": "Byte-level comparison of the exported 24-bit WAV for both sequences.",
}, open(OUT, "w", encoding="utf-8"), indent=1, ensure_ascii=False)

print(f"\n{'BROWSER AND NODE ARE BYTE-IDENTICAL' if all_match else 'DIFFERENCES FOUND'}")
print(f"wrote {OUT}")
sys.exit(0 if all_match else 1)
