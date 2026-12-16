import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
t = open(os.path.join(ROOT, "docs", "notes_log_browser.html"), encoding="utf-8",
         errors="replace").read()
m = re.search(r'<pre id="result">(.*?)</pre>', t, re.S)
b = html.unescape(m.group(1)).strip()
b = re.sub(r"^RESULT_START\s*", "", b)
b = re.sub(r"\s*RESULT_END\s*$", "", b)
browser = json.loads(b)
json.dump(browser, open(os.path.join(ROOT, "docs", "notes_log_browser.json"), "w",
                        encoding="utf-8"), indent=1, ensure_ascii=False)

node = json.load(open(os.path.join(ROOT, "docs", "notes_log_node.json"), encoding="utf-8"))

print(f"{'case':10s} {'node':>34s}   {'browser':>34s}")
print("-" * 84)
all_same = True
for key in ("meeting", "tamanho"):
    nt = node["cases"][key]["tracks"]
    bt = browser["cases"][key]["tracks"]
    nsum = ", ".join(f"{x['instrument']}={x['noteCount']}" for x in nt)
    bsum = ", ".join(f"{x['instrument']}={x['noteCount']}" for x in bt)
    same = nsum == bsum
    all_same = all_same and same
    print(f"{key:10s} {nsum:>34s}   {bsum:>34s}  {'same' if same else 'DIFFERS'}")

print()
nin = {x["instrument"] for c in node["cases"].values() for x in c["tracks"]}
bin_ = {x["instrument"] for c in browser["cases"].values() for x in c["tracks"]}
print(f"instruments in Node:    {sorted(nin)}")
print(f"instruments in browser: {sorted(bin_)}")
print(f"missing from the portable bank: {sorted(nin - bin_)}")

# Where do the missing notes land?
missing = sorted(nin - bin_)
if missing:
    print("\nnotes the browser silently dropped:")
    for key in ("meeting", "tamanho"):
        for tr in node["cases"][key]["tracks"]:
            if tr["instrument"] in missing:
                for n in tr["notes"]:
                    print(f"  {key}: {tr['instrument']} time {n['time']}s "
                          f"(sample {round(n['time']*48000)}) midi {n['midi']}")

json.dump({"nodeInstruments": sorted(nin), "browserInstruments": sorted(bin_),
           "missing": missing, "tracksDiffer": not all_same},
          open(os.path.join(ROOT, "docs", "notes_log_comparison.json"), "w",
               encoding="utf-8"), indent=1)
print("\nwrote docs/notes_log_comparison.json")
