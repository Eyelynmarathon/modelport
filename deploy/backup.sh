#!/usr/bin/env sh
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$ROOT_DIR"
mkdir -p backups
docker compose --env-file .env.production -f deploy/compose.prod.yaml exec -T gateway node scripts/backup.js
