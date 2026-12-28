@echo off
rem ============================================================
rem  永磁推进系统三维模型浏览器 - 桌面端启动器
rem  注意：本文件必须保存为 ANSI(GBK) 编码 + CRLF 换行
rem  若用 UTF-8 保存，cmd.exe 会按 GBK 解析中文导致整行断裂
rem ============================================================
setlocal
cd /d "%~dp0"

rem 清除宿主环境注入的变量，否则 Electron 无法以桌面模式启动
set ELECTRON_RUN_AS_NODE=
set NODE_OPTIONS=
set ELECTRON_NO_ATTACH_CONSOLE=

if not exist "node_modules\electron\dist\electron.exe" (
  echo [错误] 未找到 Electron 运行时，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [1/2] 未找到构建产物，正在构建前端...
  call npm run build
  if errorlevel 1 (
    echo 构建失败，请查看上方错误信息。
    pause
    exit /b 1
  )
)

echo [2/2] 正在启动桌面端...
rem 用 "." 传应用目录：已 cd 到项目根，且避免 %~dp0 末尾反斜杠转义掉引号
"%~dp0node_modules\electron\dist\electron.exe" .
if errorlevel 1 (
  echo.
  echo [启动失败] 退出码 %errorlevel%
  echo 请保留上方错误信息以便排查。
  pause
  exit /b 1
)
endlocal
