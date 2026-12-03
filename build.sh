#!/usr/bin/env bash
set -euo pipefail
VERSION="$(node -p "require('./manifest.json').version")"
mkdir -p dist
OUT="dist/paper-questions-${VERSION}.xpi"
rm -f "$OUT"
zip -q -r "$OUT" \
  manifest.json bootstrap.js core.js agents.js process.js controller.js \
  content/workbench.xhtml content/workbench.css content/visuals.js content/workbench.js \
  content/icons/icon-48.png content/icons/icon-96.png
echo "Built $OUT"
