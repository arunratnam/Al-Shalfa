#!/usr/bin/env python3
"""Writes web/update.json: the app version and the SHA-256 of every web file.
The Android app compares it with what it has and downloads only the changed files (WebUpdate.java).
Run it after changing anything in web/ and before committing (android/build.sh runs it too)."""
import hashlib, json, os, re, sys

here = os.path.dirname(os.path.abspath(__file__))
web = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "..", "web")
files = {}
for root, _, names in os.walk(web):
    for n in sorted(names):
        p = os.path.join(root, n)
        rel = os.path.relpath(p, web).replace(os.sep, "/")
        if rel == "update.json" or n.startswith("."):
            continue
        files[rel] = hashlib.sha256(open(p, "rb").read()).hexdigest()
files = dict(sorted(files.items()))
name = "?"
man = os.path.join(here, "..", "android", "AndroidManifest.xml")
if os.path.exists(man):
    m = re.search(r'android:versionName="([^"]+)"', open(man).read())
    if m:
        name = m.group(1)
digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()[:8]
out = {"version": name + "-" + digest, "files": files}
open(os.path.join(web, "update.json"), "w").write(json.dumps(out, indent=1) + "\n")
print("update.json", out["version"], len(files), "files")
