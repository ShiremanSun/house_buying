#!/usr/bin/env bash
# start.sh — 本机启动北京买房预期计算器
#
# 用法：
#   bash ./start.sh            # 默认端口 8765
#   PORT=9000 bash ./start.sh  # 自定义端口
set -euo pipefail

PORT="${PORT:-8765}"
cd "$(dirname "$0")"

echo "▶ 北京买房预期计算器"
echo "▶ 端口：${PORT}"
echo "▶ 启动后请在浏览器访问：http://localhost:${PORT}/"
echo "▶ 按 Ctrl+C 停止服务"
echo ""

if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "${PORT}"
elif command -v python >/dev/null 2>&1; then
  # Python 2 回退
  exec python -m SimpleHTTPServer "${PORT}"
elif command -v npx >/dev/null 2>&1; then
  exec npx --yes http-server -p "${PORT}" -c-1 .
else
  echo "❌ 未找到 python3 / python / npx，请先安装任一工具后再运行 start.sh" >&2
  exit 1
fi
