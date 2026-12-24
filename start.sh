#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"
export FRONTEND_PORT
export VITE_API_TARGET="http://127.0.0.1:${BACKEND_PORT}"

export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$HOME/.bun/bin:$PATH"

detect_pkg_mgr() {
  local cand
  if cand="$(command -v pnpm 2>/dev/null)" && "$cand" --version >/dev/null 2>&1; then
    echo "$cand"
    return 0
  fi
  if compgen -G "$HOME/.local/share/mise/installs/pnpm/*/pnpm" >/dev/null 2>&1; then
    cand="$(ls -1 "$HOME"/.local/share/mise/installs/pnpm/*/pnpm | sort -V | tail -n 1)"
    if [[ -x "$cand" ]] && "$cand" --version >/dev/null 2>&1; then
      echo "$cand"
      return 0
    fi
  fi
  if cand="$(command -v bun 2>/dev/null)" && "$cand" --version >/dev/null 2>&1; then
    echo "$cand"
    return 0
  fi
  if cand="$(command -v npm 2>/dev/null)" && "$cand" --version >/dev/null 2>&1; then
    echo "$cand"
    return 0
  fi
  return 1
}

port_is_free() {
  local port="$1"
  local pybin="python3"
  [[ -x "$BACKEND_DIR/.venv/bin/python" ]] && pybin="$BACKEND_DIR/.venv/bin/python"
  "$pybin" - "$port" <<'PY'
import socket, sys
port = int(sys.argv[1])
s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
try:
    s.bind(("127.0.0.1", port))
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
}

# Allow non-destructive preflight checks (e.g. ./start.sh --check)
if [[ "${1:-}" == "--check" ]]; then
  echo "BACKEND_PORT=${BACKEND_PORT}"
  echo "FRONTEND_PORT=${FRONTEND_PORT}"
  echo "VITE_API_TARGET=${VITE_API_TARGET}"
  PKG_MGR="$(detect_pkg_mgr || true)"
  echo "PKG_MGR=${PKG_MGR:-none}"
  port_is_free "$BACKEND_PORT" && echo "BACKEND_PORT_STATUS=free" || echo "BACKEND_PORT_STATUS=in_use"
  port_is_free "$FRONTEND_PORT" && echo "FRONTEND_PORT_STATUS=free" || echo "FRONTEND_PORT_STATUS=in_use"
  exit 0
fi

echo "=========================================================="
echo "  VaultFlow 启动脚本 (Backend :${BACKEND_PORT} / Frontend :${FRONTEND_PORT})"
echo "=========================================================="

if ! port_is_free "$BACKEND_PORT"; then
  echo "[错误] 后端端口 127.0.0.1:${BACKEND_PORT} 已被占用。" >&2
  echo "       请释放该端口，或指定自定义端口启动：BACKEND_PORT=18000 FRONTEND_PORT=${FRONTEND_PORT} ./start.sh" >&2
  exit 1
fi

if ! port_is_free "$FRONTEND_PORT"; then
  echo "[错误] 前端端口 127.0.0.1:${FRONTEND_PORT} 已被占用。" >&2
  echo "       请释放该端口，或指定自定义端口启动：BACKEND_PORT=${BACKEND_PORT} FRONTEND_PORT=5174 ./start.sh" >&2
  exit 1
fi

cleanup() {
  echo ""
  echo "正在停止 VaultFlow 服务..."
  [[ -n "${BACKEND_PID:-}" ]] && kill "$BACKEND_PID" 2>/dev/null || true
  [[ -n "${FRONTEND_PID:-}" ]] && kill "$FRONTEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# 1. Prepare and start FastAPI backend
if [[ ! -x "$BACKEND_DIR/.venv/bin/uvicorn" ]]; then
  if ! command -v uv >/dev/null 2>&1; then
    echo "[错误] 未检测到 backend/.venv 且未安装 uv，请先安装 uv (https://docs.astral.sh/uv/)。" >&2
    exit 1
  fi
  echo "[Backend] 正在通过 uv 初始化 Python 依赖..."
  (cd "$BACKEND_DIR" && uv sync --no-install-project)
fi

echo "[Backend] 启动 FastAPI 服务 -> http://127.0.0.1:${BACKEND_PORT}"
(
  cd "$BACKEND_DIR"
  exec "$BACKEND_DIR/.venv/bin/uvicorn" app.main:app --host 127.0.0.1 --port "$BACKEND_PORT" --reload
) &
BACKEND_PID=$!

BACKEND_READY=0
for _ in $(seq 1 30); do
  if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "[错误] 后端进程意外退出，请检查上方日志。" >&2
    exit 1
  fi
  if curl -fsS "http://127.0.0.1:${BACKEND_PORT}/api/health" >/dev/null 2>&1; then
    BACKEND_READY=1
    echo "[Backend] 就绪！"
    break
  fi
  sleep 0.4
done

if [[ "$BACKEND_READY" -ne 1 ]]; then
  echo "[错误] 后端服务在预期时间内未就绪 (http://127.0.0.1:${BACKEND_PORT}/api/health)。" >&2
  exit 1
fi

# 2. Detect working JS package manager and start Vite frontend
PKG_MGR="$(detect_pkg_mgr || true)"
if [[ -z "$PKG_MGR" ]]; then
  echo "[Frontend] 未检测到可用的 pnpm/bun/npm，仅保持后端运行。请安装 pnpm/bun/npm 后手动启动前端。"
  wait "$BACKEND_PID"
  exit 0
fi

if [[ ! -d "$FRONTEND_DIR/node_modules" ]]; then
  echo "[Frontend] 正在使用 $PKG_MGR 安装前端依赖..."
  (cd "$FRONTEND_DIR" && "$PKG_MGR" install)
fi

echo "[Frontend] 启动 Vite 开发服务器 ($PKG_MGR) -> http://127.0.0.1:${FRONTEND_PORT} (API -> ${VITE_API_TARGET})"
(
  cd "$FRONTEND_DIR"
  export FRONTEND_PORT VITE_API_TARGET
  if [[ "$(basename "$PKG_MGR")" == "npm" ]]; then
    exec "$PKG_MGR" run dev -- --host 127.0.0.1 --port "$FRONTEND_PORT"
  else
    exec "$PKG_MGR" run dev -- --host 127.0.0.1 --port "$FRONTEND_PORT"
  fi
) &
FRONTEND_PID=$!

# Wait briefly and confirm frontend process is still alive
sleep 1.2
if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
  echo "[错误] 前端开发服务器启动失败，已自动清理后端进程。" >&2
  exit 1
fi

echo ""
echo "VaultFlow 已启动："
echo "  - 前端工作台: http://127.0.0.1:${FRONTEND_PORT}"
echo "  - 后端 API:   http://127.0.0.1:${BACKEND_PORT}/docs"
echo "按 Ctrl+C 停止全部服务。"
echo ""

wait "$BACKEND_PID" "$FRONTEND_PID"
