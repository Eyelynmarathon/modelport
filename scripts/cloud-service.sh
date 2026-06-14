#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_DIR="$ROOT_DIR/.cloud-runtime"
APP_PID_FILE="$RUNTIME_DIR/app.pid"
TUNNEL_PID_FILE="$RUNTIME_DIR/tunnel.pid"
APP_LOG="$RUNTIME_DIR/app.log"
TUNNEL_LOG="$RUNTIME_DIR/tunnel.log"
ENV_FILE="$ROOT_DIR/.env.cloud"

mkdir -p "$RUNTIME_DIR"

ensure_config() {
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "Cloud configuration is missing; creating .env.cloud..."
    cd "$ROOT_DIR"
    node scripts/setup-cloud.js
  fi
}

is_running() {
  local pid_file="$1"
  [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null
}

stop_process() {
  local pid_file="$1"
  local label="$2"
  if is_running "$pid_file"; then
    local pid
    pid="$(cat "$pid_file")"
    kill "$pid" 2>/dev/null || true
    for _ in {1..20}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 "$pid" 2>/dev/null || true
    echo "$label stopped."
  fi
  rm -f "$pid_file"
}

start_app() {
  if is_running "$APP_PID_FILE"; then
    if curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1; then
      echo "ModelPort is already running (PID $(cat "$APP_PID_FILE"))."
      return
    fi
    echo "Removing a stale ModelPort process record."
    rm -f "$APP_PID_FILE"
  fi

  ensure_config
  cd "$ROOT_DIR"
  nohup node --env-file="$ENV_FILE" src/index.js >"$APP_LOG" 2>&1 &
  echo $! >"$APP_PID_FILE"

  for _ in {1..30}; do
    if curl -fsS http://127.0.0.1:3000/health >/dev/null 2>&1; then
      echo "ModelPort started on http://127.0.0.1:3000"
      return
    fi
    if ! is_running "$APP_PID_FILE"; then
      echo "ModelPort failed to start:" >&2
      tail -n 40 "$APP_LOG" >&2 || true
      rm -f "$APP_PID_FILE"
      return 1
    fi
    sleep 0.4
  done

  echo "ModelPort health check timed out. See $APP_LOG" >&2
  return 1
}

start_tunnel() {
  if [[ -z "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
    echo "CLOUDFLARE_TUNNEL_TOKEN is not set; using the cloud platform preview URL only."
    return
  fi
  if ! command -v cloudflared >/dev/null 2>&1; then
    echo "cloudflared is not installed; custom domain tunnel was skipped. The Codespaces HTTPS preview remains available." >&2
    return
  fi
  if is_running "$TUNNEL_PID_FILE"; then
    echo "Cloudflare Tunnel is already running (PID $(cat "$TUNNEL_PID_FILE"))."
    return
  fi

  nohup cloudflared tunnel --no-autoupdate run --token "$CLOUDFLARE_TUNNEL_TOKEN" >"$TUNNEL_LOG" 2>&1 &
  echo $! >"$TUNNEL_PID_FILE"
  sleep 2
  if ! is_running "$TUNNEL_PID_FILE"; then
    echo "Cloudflare Tunnel failed to start:" >&2
    tail -n 50 "$TUNNEL_LOG" >&2 || true
    rm -f "$TUNNEL_PID_FILE"
    return 1
  fi
  echo "Cloudflare Tunnel started. Custom hostname routing is managed in Cloudflare Zero Trust."
}

show_status() {
  if is_running "$APP_PID_FILE"; then
    echo "App: running (PID $(cat "$APP_PID_FILE"))"
    curl -fsS http://127.0.0.1:3000/health || true
    echo
  else
    echo "App: stopped"
  fi
  if is_running "$TUNNEL_PID_FILE"; then
    echo "Tunnel: running (PID $(cat "$TUNNEL_PID_FILE"))"
  elif [[ -n "${CLOUDFLARE_TUNNEL_TOKEN:-}" ]]; then
    echo "Tunnel: stopped"
  else
    echo "Tunnel: not configured"
  fi
}

case "${1:-start}" in
  start)
    ensure_config
    start_app
    start_tunnel
    ;;
  stop)
    stop_process "$TUNNEL_PID_FILE" "Cloudflare Tunnel"
    stop_process "$APP_PID_FILE" "ModelPort"
    ;;
  restart)
    "$0" stop
    "$0" start
    ;;
  status)
    show_status
    ;;
  logs)
    echo "== Application =="
    tail -n 80 "$APP_LOG" 2>/dev/null || true
    echo "== Tunnel =="
    tail -n 80 "$TUNNEL_LOG" 2>/dev/null || true
    ;;
  *)
    echo "Usage: $0 {start|stop|restart|status|logs}" >&2
    exit 2
    ;;
esac
