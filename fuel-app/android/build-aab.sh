#!/bin/bash
# Builds an Android App Bundle (.aab) for Google Play from the same sources as build.sh.
# Run build.sh first (it prepares build/: manifest, resources, web assets); then:
#   ANDROID_ALL=<android-all.jar> KEYSTORE=<upload key> ./build-aab.sh
# Needs aapt2 (Debian package "aapt" ships it), javac, dalvik-exchange, jarsigner. No bundletool needed:
# the bundle is the documented zip layout (base/manifest, base/res, base/resources.pb, base/dex, base/assets, BundleConfig.pb).
set -euo pipefail
cd "$(dirname "$0")"
ANDROID_ALL=${ANDROID_ALL:?set ANDROID_ALL to the android-all jar}
KS=${KEYSTORE:?set KEYSTORE to the upload key}
KS_PASS=${KS_PASS:-ezfuel}
APP_ID=${APP_ID:-com.ezstorage.fuel}
OUT=${OUT_AAB:-EZ-STORAGES.aab}
[ -f build/AndroidManifest.xml ] || { echo "Run build.sh first"; exit 1; }
rm -rf build/aab && mkdir -p build/aab/gen build/aab/classes build/aab/bundle/base/manifest build/aab/bundle/base/dex

aapt2 compile --dir build/res -o build/aab/res.zip
RENAME=()
if [ "$APP_ID" != "com.ezstorage.fuel" ]; then RENAME=(--rename-manifest-package "$APP_ID"); fi
aapt2 link --proto-format -o build/aab/proto.apk -I build/framework.apk --manifest build/AndroidManifest.xml \
  -R build/aab/res.zip --java build/aab/gen --custom-package com.ezstorage.fuel --auto-add-overlay "${RENAME[@]}"

# classes compiled against the resource ids of this bundle
javac -nowarn --release 8 -classpath "$ANDROID_ALL" -d build/aab/classes \
  $(find build/aab/gen src -name '*.java') 2>&1 | grep -v "^warning: \[options\]" || true
dalvik-exchange --dex --output=build/aab/bundle/base/dex/classes.dex build/aab/classes

(cd build/aab && mkdir -p p && cd p && unzip -q ../proto.apk)
mv build/aab/p/AndroidManifest.xml build/aab/bundle/base/manifest/
mv build/aab/p/resources.pb build/aab/bundle/base/
mv build/aab/p/res build/aab/bundle/base/
cp -r build/assets build/aab/bundle/base/assets

# BundleConfig { bundletool { version: "1.17.2" } }  (protobuf: field 1 message, inside it field 2 string)
python3 - build/aab/bundle/BundleConfig.pb <<'EOF'
import sys
v = b"1.17.2"
inner = b"\x12" + bytes([len(v)]) + v
open(sys.argv[1], "wb").write(b"\x0a" + bytes([len(inner)]) + inner)
EOF

rm -f "$OUT"
(cd build/aab/bundle && zip -q -r -X -D "../../../$OUT" BundleConfig.pb base)
jarsigner -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" -sigalg SHA256withRSA -digestalg SHA-256 "$OUT" app >/dev/null
jarsigner -verify "$OUT" >/dev/null && echo "Built $OUT"
