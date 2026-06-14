#!/usr/bin/env bash
set -euo pipefail

echo
echo "ModelPort cloud workspace"
echo "-------------------------"
bash scripts/cloud-service.sh status
echo

if [[ -n "${CODESPACE_NAME:-}" && -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]]; then
  echo "Codespaces preview: https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
else
  echo "Open the forwarded port 3000 from your cloud development platform."
fi

if [[ -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
  echo "Custom domain tunnel: configured"
else
  echo "Custom domain tunnel: not configured (optional)"
fi
echo
echo "Commands: npm run cloud:status | cloud:logs | cloud:restart"
echo
