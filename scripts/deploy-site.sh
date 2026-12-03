#!/usr/bin/env bash
# Build the site and publish it to S3 + CloudFront.
# Usage: AWS_PROFILE=<profile> scripts/deploy-site.sh   (or: scripts/deploy-site.sh <profile>)
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -ge 1 ]; then
  export AWS_PROFILE="$1"
fi
: "${AWS_PROFILE:?set AWS_PROFILE or pass the profile name as the first argument}"
export AWS_REGION="${AWS_REGION:-ap-northeast-1}"

TF_DIR="infra/site"
SITE="dist/site"

scripts/build-site.sh

BUCKET="$(terraform -chdir="$TF_DIR" output -raw bucket)"
DIST_ID="$(terraform -chdir="$TF_DIR" output -raw distribution_id)"
SITE_URL="$(terraform -chdir="$TF_DIR" output -raw site_url)"

content_type() {
  case "$1" in
    *.html) echo "text/html; charset=utf-8" ;;
    *.mjs | *.js) echo "text/javascript" ;;
    *.wasm) echo "application/wasm" ;;
    *.task) echo "application/octet-stream" ;;
    *) echo "application/octet-stream" ;;
  esac
}

while IFS= read -r -d '' file; do
  key="${file#"$SITE"/}"
  if [ "$key" = "index.html" ]; then
    cache="no-cache"
  else
    cache="public, max-age=86400"
  fi
  echo "upload s3://$BUCKET/$key"
  aws s3 cp "$file" "s3://$BUCKET/$key" \
    --content-type "$(content_type "$key")" \
    --cache-control "$cache" \
    --only-show-errors
done < <(find "$SITE" -type f ! -name '.DS_Store' -print0)

aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/index.html" \
  --query 'Invalidation.Id' --output text

for path in index.html mediapipe/wasm/vision_wasm_internal.wasm models/face_landmarker.task; do
  echo "--- $SITE_URL/$path"
  curl -sI "$SITE_URL/$path" | head -n 1
done
