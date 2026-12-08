#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
command -v openssl >/dev/null
if [ ! -f .env ]; then
  umask 077
  {
    echo 'APP_IMAGE=registry.cn-wulanchabu.aliyuncs.com/sn-pub/jobning:20261207-share-v8'
    echo 'PORT=4180'
    echo 'COOKIE_SECURE=false'
    echo 'ADMIN_USER=admin'
    printf 'MYSQL_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    printf 'MYSQL_ROOT_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    printf 'ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 24)"
  } > .env
fi
docker compose --env-file .env -f compose.yaml pull
docker compose --env-file .env -f compose.yaml up -d --wait --wait-timeout 300
echo '服务已启动，端口默认 4180；管理员账号和密码保存在当前目录 .env。'
