#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# 永磁推进系统三维模型浏览器 —— Linux 桌面端启动脚本（开发用）
#
# 对应 Windows 下的「启动桌面端.cmd」。
# 前提：已执行过 npm install 且 npm run build 已生成 dist/。
#
# 用法：
#   chmod +x 启动桌面端.sh
#   ./启动桌面端.sh
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")"

# 清理可能污染 Electron 的宿主环境变量
# （某些 IDE / 终端会注入这些，导致 Electron 退化成纯 Node 进程）
unset ELECTRON_RUN_AS_NODE
unset NODE_OPTIONS

if [ ! -d dist ]; then
  echo "未找到 dist/ 目录，请先执行：npm run build"
  exit 1
fi

if [ ! -x node_modules/electron/dist/electron ]; then
  echo "未找到 Electron 可执行文件，请先执行：npm install"
  exit 1
fi

# 麒麟 / 国产系统常见问题：内核关闭了 user namespace，Electron 沙箱起不来。
# 检测到沙箱不可用时自动加 --no-sandbox（仅在必要时降级）。
SANDBOX_FLAG=""
if [ -f /proc/sys/kernel/unprivileged_userns_clone ]; then
  if [ "$(cat /proc/sys/kernel/unprivileged_userns_clone)" = "0" ]; then
    echo "检测到系统禁用了非特权 user namespace，Electron 沙箱不可用，自动降级为 --no-sandbox"
    SANDBOX_FLAG="--no-sandbox"
  fi
fi

# 同样检测 user.max_user_namespaces
if [ -z "$SANDBOX_FLAG" ] && [ -f /proc/sys/user/max_user_namespaces ]; then
  if [ "$(cat /proc/sys/user/max_user_namespaces)" = "0" ]; then
    echo "检测到 user.max_user_namespaces=0，Electron 沙箱不可用，自动降级为 --no-sandbox"
    SANDBOX_FLAG="--no-sandbox"
  fi
fi

exec ./node_modules/electron/dist/electron . $SANDBOX_FLAG "$@"
