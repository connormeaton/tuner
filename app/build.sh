#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# ./build.sh            → Tonus Pro (the default): ../Tonus.apk
# ./build.sh standard   → Tonus Standard, chromatic only: ../TonusStandard.apk (installs alongside Pro)
EDITION=${1:-pro}
SDK=~/Library/Android/sdk
BT=$SDK/build-tools/34.0.0
JAR=$SDK/platforms/android-34/android.jar
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
rm -rf build && mkdir -p build/classes build/dex
cp -R assets build/assets && cp AndroidManifest.xml build/AndroidManifest.xml
if [ "$EDITION" = standard ]; then
  OUT=../TonusStandard.apk; PKG=(--rename-manifest-package com.tuner.standard)
  sed -i '' 's/^const EDITION = "pro";/const EDITION = "standard";/' build/assets/index.html
  sed -i '' 's/android:label="Tonus"/android:label="Tonus Standard"/' build/AndroidManifest.xml
  grep -q 'const EDITION = "standard";' build/assets/index.html || { echo "edition switch not found"; exit 1; }
else
  OUT=../Tonus.apk; PKG=()
fi
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/unsigned.apk -I $JAR --manifest build/AndroidManifest.xml -A build/assets ${PKG[@]+"${PKG[@]}"} build/res.zip --java build/gen
$JAVA_HOME/bin/javac -source 8 -target 8 -classpath $JAR -d build/classes src/com/tuner/*.java build/gen/com/tuner/R.java 2>&1 | grep -v "warning" || true
$BT/d8 --min-api 24 --lib $JAR --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../unsigned.apk classes.dex)
$BT/zipalign -f 4 build/unsigned.apk build/aligned.apk
[ -f release.keystore ] || $JAVA_HOME/bin/keytool -genkeypair -keystore release.keystore -alias tuner \
  -keyalg RSA -keysize 2048 -validity 10000 -storepass tunerapp -keypass tunerapp -dname "CN=Tuner" >/dev/null 2>&1
$BT/apksigner sign --ks release.keystore --ks-pass pass:tunerapp --key-pass pass:tunerapp --out $OUT build/aligned.apk
$BT/apksigner verify $OUT && echo "Built $OUT ($EDITION)"
