#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v go >/dev/null || { echo '请先安装 Go 1.22 或更高版本'; exit 1; }
if [ -z "${MYSQL_DSN:-}" ]; then
  command -v docker >/dev/null || { echo '请安装并启动 Docker Desktop，或通过 MYSQL_DSN 配置已有 MySQL'; exit 1; }
  docker info >/dev/null 2>&1 || { echo '请先启动 Docker Desktop'; exit 1; }
  docker compose up -d --wait --wait-timeout 120
fi
mkdir -p data
(cd backend && go build -o ../data/wordprism .)
cd backend
exec ../data/wordprism
