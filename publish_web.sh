#!/bin/bash
# Copies the app into the website repo as /tuner (eatonconnor.com/tuner/).
# Review with `git status` in the site repo, then commit and push to publish.
set -euo pipefail
cd "$(dirname "$0")"
SITE=~/Documents/connormeaton.github.io
OUT=$SITE/tuner
rm -rf "$OUT" && mkdir -p "$OUT/fonts" "$OUT/icons"
cp app/assets/index.html "$OUT/"
cp app/assets/fonts/EBGaramond.ttf app/assets/fonts/EBGaramond-Italic.ttf app/assets/fonts/CinzelDecorative-Regular.ttf app/assets/fonts/OFL*.txt "$OUT/fonts/"
mkdir -p "$OUT/samples" && cp app/assets/samples/*.js "$OUT/samples/"
cp web/manifest.webmanifest "$OUT/"
cp web/icons/*.png "$OUT/icons/"
# New cache name each publish so phones drop old cached files
sed "s/const CACHE = \"tuner-v1\";/const CACHE = \"tuner-$(date +%Y%m%d%H%M%S)\";/" web/sw.js > "$OUT/sw.js"
echo "Copied to $OUT"
