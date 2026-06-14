#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Repairing ModelPort cloud runtime..."
node scripts/setup-cloud.js
bash scripts/cloud-service.sh stop || true
bash scripts/cloud-service.sh start

echo
echo "Verifying the website..."
curl -fsS http://127.0.0.1:3000/health
echo
echo "ModelPort is healthy. Refresh the forwarded port 3000 page."
