#!/usr/bin/env python3
"""Replace any hardcoded tree ROOT line with one derived from the file's own path."""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TOOLS = os.path.join(ROOT, "tools")
NEW = 'ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))'

changed = []
for dirpath, dirnames, filenames in os.walk(TOOLS):
    dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git")]
    for name in filenames:
        if not name.endswith(".py"):
            continue
        p = os.path.join(dirpath, name)
        lines = open(p, encoding="utf-8").read().splitlines()
        hit = False
        out = []
        for line in lines:
            s = line.strip()
            if s.startswith("ROOT") and "PAVI_AUDIO_ENGINE_ART_A01_" in s and "=" in s:
                out.append(NEW)
                hit = True
            else:
                out.append(line)
        if not hit:
            continue
        text = "\n".join(out) + "\n"
        if "import os" not in text:
            text = text.replace("import json", "import json\nimport os", 1)
        open(p, "w", encoding="utf-8", newline="\n").write(text)
        changed.append(os.path.relpath(p, ROOT))

print(f"fixed {len(changed)} file(s)")
for c in changed:
    print(f"  {c}")

bad = []
for dirpath, dirnames, filenames in os.walk(TOOLS):
    dirnames[:] = [d for d in dirnames if d not in ("node_modules", ".git")]
    for name in filenames:
        if not name.endswith(".py"):
            continue
        p = os.path.join(dirpath, name)
        for line in open(p, encoding="utf-8"):
            s = line.strip()
            if s.startswith("ROOT") and "PAVI_AUDIO_ENGINE_ART_A01_" in s:
                bad.append(os.path.relpath(p, ROOT))
                break

print(f"remaining hardcoded: {len(bad)}")
for b in bad:
    print(f"  {b}")
sys.exit(1 if bad else 0)
