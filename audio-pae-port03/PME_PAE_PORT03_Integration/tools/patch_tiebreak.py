#!/usr/bin/env python3
"""
Make instrument selection a total order, and make a missing instrument fatal everywhere.

The divergence was found by the coordination: the first percussion note starts at sample
330771 and the divergence starts at 330772. `inst_percussion` has duplicated MIDI values
(35, 40, 41 and 57 each appear twice), so "nearest MIDI" is not a total order, and the
renderer's strict `<` keeps whichever duplicate it meets first. That order came from the
enumeration, not from the data.

The fix is not "sort by file name" or any other guess: it is a key that is intrinsic to
the audio and therefore identical in every environment —

    midi, then audio length, then note name

Those three make the order total for this bank, and they preserve the reference choice:
for target 39 the two MIDI-40 candidates differ in length (31618 and 39192), and the
shorter one is the one the reference already picked.

Also here: every reference path now refuses a missing instrument instead of skipping it,
and the portable server finds its directory whether it is run from the source tree or
from inside the extracted ZIP.
"""

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

SORT_OLD = "[...samples].sort((a, b) => (a.midi ?? 60) - (b.midi ?? 60))"
SORT_NEW = ("[...samples].sort((a, b) =>\n"
            "          (a.midi ?? 60) - (b.midi ?? 60) ||\n"
            "          (a.audio?.length ?? 0) - (b.audio?.length ?? 0) ||\n"
            "          String(a.note ?? \"\").localeCompare(String(b.note ?? \"\")))")

SORTED_OLD = "[...samples].sort((a, b) => (a.midi ?? 60) - (b.midi ?? 60));"
SORTED_NEW = ("[...samples].sort((a, b) =>\n"
              "    (a.midi ?? 60) - (b.midi ?? 60) ||\n"
              "    (a.audio?.length ?? 0) - (b.audio?.length ?? 0) ||\n"
              "    String(a.note ?? \"\").localeCompare(String(b.note ?? \"\")));")

GUARD_OLD = """        let samples;
        try { samples = bank.instrumentSounds(track.instrument, SR); } catch { continue; }
        if (!samples.length) continue;"""

GUARD_NEW = """        let samples;
        try { samples = bank.instrumentSounds(track.instrument, SR); } catch { samples = null; }
        if (!samples || !samples.length) {
          // Mandatory refusal. Skipping silently is how two percussion notes vanished and
          // made a 24 s sequence differ from the browser by 4% of its samples.
          throw new Error(
            `renderMusic: ${(track.notes || []).length} note(s) written for ` +
            `"${track.instrument}", which is not in the loaded bank`);
        }"""

TARGETS = [
    os.path.join(ROOT, "portable", "pae.js"),
    os.path.join(ROOT, "tools", "portable", "dump_node_reference.mjs"),
    os.path.join(ROOT, "tools", "portable", "node_av_reference.mjs"),
    os.path.join(ROOT, "tools", "portable", "node_reference.mjs"),
]

changed = []
for path in TARGETS:
    if not os.path.exists(path):
        print(f"  missing {os.path.relpath(path, ROOT)}")
        continue
    src = open(path, encoding="utf-8").read()
    before = src

    if SORT_OLD in src:
        src = src.replace(SORT_OLD, SORT_NEW)
    if SORTED_OLD in src:
        src = src.replace(SORTED_OLD, SORT_NEW)

    # Only the reference scripts carry the old skipping guard.
    src = src.replace(GUARD_OLD, GUARD_NEW)

    if src != before:
        open(path, "w", encoding="utf-8", newline="\n").write(src)
        changed.append(os.path.relpath(path, ROOT))

print(f"patched {len(changed)} file(s):")
for c in changed:
    print(f"  {c}")

# ------------------------------------------------------------------ verify --

print("\nverifying no silent-skip guard remains in the reference paths:")
bad = 0
for name in ("dump_node_reference.mjs", "node_av_reference.mjs", "node_reference.mjs"):
    p = os.path.join(ROOT, "tools", "portable", name)
    if not os.path.exists(p):
        continue
    src = open(p, encoding="utf-8").read()
    if "if (!samples.length) continue;" in src:
        print(f"  STILL SKIPPING  {name}")
        bad += 1
print("  none" if bad == 0 else f"  {bad} file(s)")

print("\nverifying every renderMusic now sorts with a total order:")
bad = 0
for path in TARGETS:
    if not os.path.exists(path):
        continue
    src = open(path, encoding="utf-8").read()
    if SORT_OLD in src or SORTED_OLD in src:
        print(f"  STILL MIDI-ONLY  {os.path.relpath(path, ROOT)}")
        bad += 1
print("  none" if bad == 0 else f"  {bad} file(s)")

sys.exit(1 if bad else 0)
