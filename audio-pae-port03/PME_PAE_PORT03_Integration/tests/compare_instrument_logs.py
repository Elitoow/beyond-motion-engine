import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
n = json.load(open(os.path.join(ROOT, "docs", "instrument_log_node.json"), encoding="utf-8"))
b = json.load(open(os.path.join(ROOT, "docs", "instrument_log_browser.json"), encoding="utf-8"))

print("instrument sample identity and order")
print(f"{'note':>5} {'midi':>4} {'len n':>9} {'len b':>9} {'node hash':>17} {'browser hash':>17} same")
print("-" * 82)

ok = True
for sn, sb in zip(n["samples"], b["samples"]):
    same = sn["hash"] == sb["hash"] and sn["length"] == sb["length"]
    ok = ok and same
    print(f"{sn['file']:>5} {sn['midi']:>4} {sn['length']:>9} {sb['length']:>9} "
          f"{sn['hash']:>17} {sb['hash']:>17} {same}")

order_same = n["instrumentSoundsOrder"] == b["instrumentSoundsOrder"]
sel_n = {k: v["file"] for k, v in n["selection"].items()}
sel_b = {k: v["file"] for k, v in b["selection"].items()}
sel_same = sel_n == sel_b

print()
print(f"enumeration order identical: {order_same}  ({', '.join(b['instrumentSoundsOrder'])})")
print(f"selection identical:         {sel_same}")
print(f"sample bytes identical:      {ok}")
print(f"manifest sample count:       node {n['manifestSampleCount']}, browser {b['manifestSampleCount']}")

if not ok:
    print("\ndiffering samples:")
    for sn, sb in zip(n["samples"], b["samples"]):
        if sn["hash"] != sb["hash"] or sn["length"] != sb["length"]:
            print(f"  {sn['file']}: node {sn['length']} {sn['hash']} vs "
                  f"browser {sb['length']} {sb['hash']}")

json.dump({
    "enumerationOrderIdentical": order_same,
    "selectionIdentical": sel_same,
    "sampleBytesIdentical": ok,
    "order": b["instrumentSoundsOrder"],
    "selection": sel_b,
    "tieTargets": {k: sel_n.get(k) for k in ("43", "67", "79", "91", "94")},
    "conclusion": ("the enumeration-order / tie hypothesis is FALSIFIED: both environments "
                   "return the same order and resolve every tie to the same sample"
                   if order_same and sel_same and ok else
                   "the environments differ; see fields above"),
}, open(os.path.join(ROOT, "docs", "instrument_log_comparison.json"), "w",
        encoding="utf-8"), indent=1)

print("\nwrote docs/instrument_log_comparison.json")
sys.exit(0 if (order_same and sel_same and ok) else 1)
