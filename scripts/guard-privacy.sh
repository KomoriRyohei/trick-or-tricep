#!/usr/bin/env bash
# Fails when app code could keep or send the camera image, or ask for an exact location.
# Faces leave the device as numbers only (.kiro/steering/privacy.md). Run by a Kiro hook after every save under apps/.
set -uo pipefail
cd "$(dirname "$0")/.."
found=$(grep -rnE 'MediaRecorder|captureStream|ImageCapture|toDataURL|toBlob|getImageData|putImageData|drawImage|createImageBitmap|getContext\(|navigator\.geolocation|getCurrentPosition|watchPosition|x-forwarded-for|sourceIp' \
  apps --include='*.ts' --include='*.tsx' --include='*.html' --include='*.mjs' --exclude-dir=node_modules --exclude-dir=test --exclude-dir=e2e || true)
if [ -n "$found" ]; then
  echo "privacy guard: these lines can keep or send an image, or read an exact location. Faces must stay numbers only." >&2
  echo "$found" >&2
  exit 1
fi
echo "privacy guard: ok"
