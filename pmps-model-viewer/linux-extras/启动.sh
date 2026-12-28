#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# 永磁推进系统三维模型浏览器 · 麒麟版启动脚本
#
# 首次使用前如提示无权限，先执行一次：
#   chmod +x 启动.sh pmps-model-viewer chrome-sandbox chrome_crashpad_handler
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")"

BIN="./pmps-model-viewer"

if [ ! -f "$BIN" ]; then
  echo "✗ 未找到 pmps-model-viewer，请确认解压完整。"
  exit 1
fi

# 保险起见补一次可执行位（某些解压工具会丢权限）
chmod +x "$BIN" chrome-sandbox chrome_crashpad_handler 2>/dev/null || true

# ---------------------------------------------------------------------------
# 沙箱检测：麒麟部分版本关闭了 user namespace，Electron 沙箱起不来
# ---------------------------------------------------------------------------
SANDBOX_FLAG=""
REASON=""

if [ -f /proc/sys/kernel/unprivileged_userns_clone ]; then
  if [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = "0" ]; then
    SANDBOX_FLAG="--no-sandbox"
    REASON="kernel.unprivileged_userns_clone=0"
  fi
fi

if [ -z "$SANDBOX_FLAG" ] && [ -f /proc/sys/user/max_user_namespaces ]; then
  if [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null)" = "0" ]; then
    SANDBOX_FLAG="--no-sandbox"
    REASON="user.max_user_namespaces=0"
  fi
fi

if [ -n "$SANDBOX_FLAG" ]; then
  echo "提示：检测到 $REASON，Electron 沙箱不可用，已自动加 $SANDBOX_FLAG"
fi

# ---------------------------------------------------------------------------
# 图形后端：Wayland 会话下 Electron 容易窗口错位，优先走 X11
# ---------------------------------------------------------------------------
if [ -n "${WAYLAND_DISPLAY:-}" ] && [ -z "${GDK_BACKEND:-}" ]; then
  export GDK_BACKEND=x11
  echo "提示：检测到 Wayland 会话，已切换到 X11 后端（GDK_BACKEND=x11）"
fi

exec "$BIN" $SANDBOX_FLAG "$@"
