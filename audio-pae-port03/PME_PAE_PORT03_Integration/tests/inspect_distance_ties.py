import collections
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SB = os.path.join(ROOT, "soundbank")
m = json.load(open(os.path.join(SB, "manifest.json"), encoding="utf-8-sig"))
inst = [i for i in m["instruments"] if i["id"] == "inst_harp"][0]
samples = [(i, s.get("midi", 60), s["file"].split("/")[-1]) for i, s in enumerate(inst["samples"])]

print("distance ties: targets where two samples are equally near\n")
ties = []
for target in range(0, 128):
    dists = sorted(set(abs(midi - target) for _, midi, _ in samples))
    best = dists[0]
    near = [(i, midi, f) for i, midi, f in samples if abs(midi - target) == best]
    if len(near) > 1:
        ties.append((target, best, near))

for target, d, near in ties:
    names = ", ".join(f"idx{i} midi{midi}" for i, midi, _ in near)
    print(f"  target {target:3d}  distance {d}  -> {names}")

print(f"\n{len(ties)} tie target(s) out of 128")

if ties:
    first = ties[0]
    target, d, near = first
    print(f"\nif the enumeration order is [dir] the pick is idx{near[0][0]} "
          f"({near[0][2]}); if reversed it is idx{near[-1][0]} ({near[-1][2]})")
    print("the two candidates are different files, so the audio differs from that note on.")
else:
    print("no distance ties: enumeration order cannot change the selection for this "
          "instrument, so the ordering hypothesis does not explain the divergence.")

# Report the selection map so the browser and Node logs can be compared against it.
sel = {}
for target in range(0, 128):
    best_i, best_d = None, 10 ** 9
    for i, midi, _f in samples:
        dd = abs(midi - target)
        if dd < best_d:
            best_d, best_i = dd, i
    sel[target] = best_i

json.dump({"order": [s[2] for s in samples],
           "midi": [s[1] for s in samples],
           "selection": sel,
           "ties": [{"target": t, "distance": d, "candidates": [n[0] for n in near]}
                    for t, d, near in ties]},
          open(os.path.join(ROOT, "docs", "instrument_selection.json"), "w",
               encoding="utf-8"), indent=1)
print("\nwrote docs/instrument_selection.json")
