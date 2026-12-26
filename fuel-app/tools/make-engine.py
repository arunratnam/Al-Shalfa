#!/usr/bin/env python3
"""Copies the stock engine out of web/inventory.js into firebase/functions/stockengine.js, word for word, so the customer portal
(server) and the app can never work out the stock differently. Run after any change to the engine in inventory.js, then rebuild the
server zip. `--check` only says whether the copy is still the same."""
import os, re, sys
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, "..", "web", "inventory.js"), encoding="utf-8").read().split("\n")
NAMES = ["q0", "norm", "units", "fq", "pidList", "parts", "itemKey", "expOk", "keyOf", "baseOf", "expOfKey", "locOf", "sortMoves", "build"]
def grab(name):
    i = next(k for k, l in enumerate(src) if l.startswith("  function " + name + "("))
    if src[i].rstrip().endswith("}") and src[i].count("{") == src[i].count("}"):
        return [src[i]]
    j = next(k for k in range(i + 1, len(src)) if src[k] == "  }")
    return src[i:j + 1]
out = ["/* MADE BY tools/make-engine.py from web/inventory.js - do not edit here. */", '"use strict";', next(l for l in src if l.startswith("  var EXPK"))]
for n in NAMES:
    out += grab(n)
out += ['  function trList(t) { return (Array.isArray(t) ? t : []).filter(function (x) { return x && x.status !== "cancelled" && x.customerId && x.date; }); }',
        "module.exports = { build: build, fq: fq, units: units, keyOf: keyOf, expOk: expOk };", ""]
text, dest = "\n".join(out), os.path.join(here, "..", "firebase", "functions", "stockengine.js")
if "--check" in sys.argv:
    same = os.path.exists(dest) and open(dest, encoding="utf-8").read() == text
    print("stock engine copy:", "same" if same else "DIFFERENT - run tools/make-engine.py"); sys.exit(0 if same else 1)
open(dest, "w", encoding="utf-8").write(text); print("stockengine.js written", len(out), "lines")
