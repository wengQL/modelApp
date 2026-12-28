#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# 永磁推进系统三维模型浏览器 —— 麒麟系统（x86_64）一键构建脚本
#
# 用法：
#   chmod +x build-linux.sh
#   ./build-linux.sh              # 打 AppImage + deb + rpm
#   ./build-linux.sh appimage     # 只打 AppImage（免安装，最省事）
#   ./build-linux.sh deb          # 只打 deb（Ubuntu 系麒麟）
#   ./build-linux.sh rpm          # 只打 rpm（openEuler / CentOS 系麒麟）
#
# 产物输出到 release-linux/ 目录。
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")"

TARGET="${1:-all}"

echo "=============================================="
echo " 永磁推进系统三维模型浏览器 · Linux 构建"
echo "=============================================="

# ---------------------------------------------------------------------------
# 1. 环境检查
# ---------------------------------------------------------------------------
echo ""
echo "[1/5] 检查构建环境..."

if ! command -v node >/dev/null 2>&1; then
  echo "✗ 未找到 Node.js。"
  echo "  需要 Node.js 18 或更高版本。"
  echo "  麒麟 / Ubuntu 系：sudo apt install -y nodejs npm"
  echo "  或从 https://nodejs.org 下载 Linux x64 二进制包解压到 ~/.local"
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "✗ Node.js 版本过低：$(node -v)，需要 18 或更高。"
  exit 1
fi
echo "  Node.js  $(node -v)"
echo "  npm      $(npm -v)"

ARCH="$(uname -m)"
if [ "$ARCH" != "x86_64" ] && [ "$ARCH" != "amd64" ]; then
  echo "✗ 当前架构为 $ARCH，本脚本按 x86_64 构建。"
  echo "  如果目标机是飞腾 / 鲲鹏（ARM64），需要改用 arm64 目标并下载 arm64 版 Electron。"
  exit 1
fi
echo "  架构     $ARCH"

GLIBC_VER="$(ldd --version 2>/dev/null | head -1 | grep -oE '[0-9]+\.[0-9]+$' || echo '未知')"
echo "  glibc    $GLIBC_VER"
echo "  （Electron 37 官方 Linux 构建基于 Ubuntu 20.04，要求 glibc ≥ 2.28）"

# ---------------------------------------------------------------------------
# 2. 国内镜像加速（麒麟机器直连 npm 官方源通常很慢）
# ---------------------------------------------------------------------------
echo ""
echo "[2/5] 配置下载镜像..."

NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
ELECTRON_MIRROR="${ELECTRON_MIRROR:-https://registry.npmmirror.com/-/binary/electron/}"
EB_MIRROR="${ELECTRON_BUILDER_BINARIES_MIRROR:-https://registry.npmmirror.com/-/binary/electron-builder-binaries/}"

export ELECTRON_MIRROR
export ELECTRON_BUILDER_BINARIES_MIRROR

echo "  npm registry            $NPM_REGISTRY"
echo "  ELECTRON_MIRROR         $ELECTRON_MIRROR"
echo "  ELECTRON_BUILDER_...    $EB_MIRROR"
echo "  （如需改用官方源：NPM_REGISTRY=https://registry.npmjs.org ./build-linux.sh）"

# ---------------------------------------------------------------------------
# 3. 安装依赖
# ---------------------------------------------------------------------------
echo ""
echo "[3/5] 安装依赖（首次较慢，请耐心等待）..."

if [ -d node_modules ] && [ -f node_modules/.package-lock.json ]; then
  echo "  检测到已有 node_modules，跳过安装。"
  echo "  如需重装：rm -rf node_modules 后重新执行本脚本。"
else
  npm install --registry="$NPM_REGISTRY" --no-audit --no-fund
fi

# ---------------------------------------------------------------------------
# 4. 构建前端
# ---------------------------------------------------------------------------
echo ""
echo "[4/5] 构建前端产物..."

npx tsc -b
npx vite build

# ---------------------------------------------------------------------------
# 5. 打包
# ---------------------------------------------------------------------------
echo ""
echo "[5/5] 打包 Linux 目标：$TARGET"

case "$TARGET" in
  appimage|AppImage)
    npx electron-builder --linux AppImage --x64
    ;;
  deb)
    npx electron-builder --linux deb --x64
    ;;
  rpm)
    npx electron-builder --linux rpm --x64
    ;;
  dir)
    npx electron-builder --linux --dir --x64
    ;;
  all)
    npx electron-builder --linux AppImage deb rpm --x64
    ;;
  *)
    echo "✗ 未知目标：$TARGET"
    echo "  可选：appimage | deb | rpm | dir | all"
    exit 1
    ;;
esac

# ---------------------------------------------------------------------------
# 完成
# ---------------------------------------------------------------------------
echo ""
echo "=============================================="
echo " 构建完成"
echo "=============================================="
echo ""
echo "产物目录：$(pwd)/release-linux/"
echo ""
if [ -d release-linux ]; then
  ls -lh release-linux/ | grep -vE '^total|^d' || true
fi
echo ""
echo "下一步："
echo "  · AppImage：chmod +x *.AppImage 后直接双击或命令行运行，免安装"
echo "  · deb：     sudo dpkg -i *.deb   （或 sudo apt install ./xxx.deb）"
echo "  · rpm：     sudo rpm -i *.rpm    （或 sudo dnf install ./xxx.rpm）"
echo ""
echo "详见《麒麟系统部署说明.md》"
