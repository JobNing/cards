# 服务器部署

需要 Linux x86_64 服务器、Docker Engine、Docker Compose v2、openssl。

将本目录的 compose.yaml 和 start.sh 上传到服务器同一目录，执行：

```sh
docker login registry.cn-wulanchabu.aliyuncs.com
sh start.sh
```

访问 `http://服务器IP:4180`，需在服务器安全组放行 TCP 4180。管理员入口 `/admin.html`，账号默认 admin，初始随机密码见 `.env` 中 ADMIN_PASSWORD。

MySQL 不映射公网端口，数据保存在 Docker 命名卷。不要执行 `docker compose down -v`，该命令会删除数据库。

可编辑 `.env` 配置 PORT、BIND_IP。若通过 HTTPS 反向代理访问，设置 COOKIE_SECURE=true；只允许本机代理访问时设置 BIND_IP=127.0.0.1。修改后重新运行 `sh start.sh`。

手机验证码功能需要在源码 `backend/config.go` 填写 aliyunAccessKeyID 和 aliyunAccessKeySecret，使用具备短信服务权限的凭据，然后重新构建并推送应用镜像、更新服务器容器。密钥会编译到应用中，请勿公开源码或镜像。短信签名和模板沿用项目后端配置。未配置时短信功能不可用。

```sh
# 查看状态和日志
docker compose ps
docker compose logs --tail=100 app
# 停止（保留数据库）
docker compose down
```

首次运行会自动生成 `.env`；后续运行保留原密码。请妥善保存该文件。
