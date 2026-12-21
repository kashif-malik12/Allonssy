#!/bin/bash
# Build and deploy Flutter web to VPS.
# Copy .env.local.example to .env.local and fill in your values before running.
#
# Usage:
#   bash scripts/build_web.sh          # build only
#   bash scripts/build_web.sh --deploy # build + deploy to VPS

set -e

DEPLOY=false
if [[ "$1" == "--deploy" ]]; then
  DEPLOY=true
fi

VPS_USER="deploy"
VPS_HOST="home-web"
VPS_PATH="/var/www/local_social_web"

ENV_FILE="$(dirname "$0")/../.env.local"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: .env.local not found. Copy .env.local.example to .env.local and fill in your values."
  exit 1
fi

# Load env vars
set -a
source "$ENV_FILE"
set +a

# Generate firebase-messaging-sw.js from template
TEMPLATE="web/firebase-messaging-sw.js.template"
OUTPUT="web/firebase-messaging-sw.js"
sed "s|{{FIREBASE_WEB_API_KEY}}|${FIREBASE_WEB_API_KEY}|g" "$TEMPLATE" > "$OUTPUT"
echo "Generated $OUTPUT"

# Build Flutter web
flutter build web \
  --dart-define=FIREBASE_WEB_API_KEY="${FIREBASE_WEB_API_KEY}"

# Keep the old URL available for browsers updating a cached Flutter worker.
cp scripts/retire_flutter_worker.js build/web/flutter_service_worker.js

# Ensure index.html is present in build output (Flutter can omit it in some cases)
if [ ! -f "build/web/index.html" ]; then
  sed 's|\$FLUTTER_BASE_HREF|/|g' web/index.html > build/web/index.html
  echo "Copied and patched web/index.html to build/web/"
fi

# Flutter does not automatically emit web/.well-known files into build/web.
if [ -d "web/.well-known" ]; then
  mkdir -p "build/web/.well-known"
  cp -r web/.well-known/* "build/web/.well-known/"
  echo "Copied web/.well-known into build/web/.well-known/"
fi

echo "Web build complete."

# Deploy to VPS (preserve cron-generated HTML, restaurant_web, merchants, reels, etc.)
if [ "$DEPLOY" = true ]; then
  echo "Deploying to ${VPS_USER}@${VPS_HOST}:${VPS_PATH}..."
  ssh "${VPS_USER}@${VPS_HOST}" "rm -rf ${VPS_PATH}/assets ${VPS_PATH}/canvaskit ${VPS_PATH}/icons ${VPS_PATH}/.well-known ${VPS_PATH}/index.html ${VPS_PATH}/flutter.js ${VPS_PATH}/flutter_bootstrap.js ${VPS_PATH}/flutter_service_worker.js ${VPS_PATH}/main.dart.js ${VPS_PATH}/manifest.json ${VPS_PATH}/version.json ${VPS_PATH}/.last_build_id ${VPS_PATH}/firebase-messaging-sw.js ${VPS_PATH}/firebase-messaging-sw.js.template"
  scp -r build/web/. "${VPS_USER}@${VPS_HOST}:${VPS_PATH}/"
  # Remove template file from server (not needed at runtime)
  ssh "${VPS_USER}@${VPS_HOST}" "rm -f ${VPS_PATH}/firebase-messaging-sw.js.template"
  echo "Deploy complete. Live at https://app.allonssy.com"
fi
