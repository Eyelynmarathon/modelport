#!/usr/bin/env sh
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env.production ]; then
  echo "Missing .env.production. Copy .env.production.example and fill the secrets." >&2
  exit 1
fi

docker compose --env-file .env.production -f deploy/compose.prod.yaml config >/dev/null
docker compose --env-file .env.production -f deploy/compose.prod.yaml up -d --build
docker compose --env-file .env.production -f deploy/compose.prod.yaml ps
