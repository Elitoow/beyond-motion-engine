import html
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DUMP = os.path.join(ROOT, "docs", "diag_dump.html")

text = open(DUMP, encoding="utf-8", errors="replace").read()
m = re.search(r'<pre id="result">(.*?)</pre>', text, re.S)
if not m:
    print("no result block")
    sys.exit(1)

body = html.unescape(m.group(1)).strip()
body = re.sub(r"^RESULT_START\s*", "", body)
body = re.sub(r"\s*RESULT_END\s*$", "", body)
data = json.loads(body)
json.dump(data, open(os.path.join(ROOT, "docs", "divergence.json"), "w",
                     encoding="utf-8"), indent=1, ensure_ascii=False)

if not data.get("ok"):
    print("FAILED:", data.get("error") or data.get("stage"))
    sys.exit(1)

print(f"environment: {data['env']['userAgent'][:80]}")
print(f"node runtime: {data['env']['nodeRuntime']}\n")

hdr = f"{'stem':16s} {'differing':>10s} {'%':>10s} {'first':>8s} {'max abs':>11s} {'RMSE':>11s} {'dPeak':>9s} {'dGated':>9s}"
print(hdr)
print("-" * len(hdr))

for name, s in data["stems"].items():
    print(f"{name:16s} {s['differing']:>10d} {s['percent']:>9.6f}% "
          f"{str(s['firstDivergentIndex']):>8s} {s['maxAbsError']:>11.9f} "
          f"{s['rmse']:>11.3e} {s['peakDb']['delta']:>9.6f} {s['gatedDb']['delta']:>9.6f}")

print("\ndeterminism within the browser")
for k, d in data["determinism"].items():
    print(f"  {k}: {'identical' if d['identical'] else 'DIFFERS'} "
          f"({d['differing']} samples, max abs {d['maxAbsError']})")

print("\ninterpretation")
identical = [n for n, s in data["stems"].items() if s["identical"]]
differing = [n for n, s in data["stems"].items() if not s["identical"]]
print(f"  byte-identical stems: {', '.join(identical) or 'none'}")
if differing:
    worst = max(differing, key=lambda n: data["stems"][n]["maxAbsError"])
    s = data["stems"][worst]
    print(f"  differing stems: {', '.join(differing)}")
    print(f"  largest: {worst} at {s['percent']:.6f}% of samples, "
          f"first at index {s['firstDivergentIndex']} (frame {s['firstDivergentFrame']})")
    print(f"  max absolute error {s['maxAbsError']:.9f} ({20 * __import__('math').log10(max(s['maxAbsError'], 1e-20)):.1f} dBFS)")
