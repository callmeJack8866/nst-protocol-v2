# NST 公网 IP HTTPS 运维记录

入口：<https://165.154.40.91/nst/orders>。原 HTTP 入口保留，不强制跳转。

本次只调整公网 IP 站点的 TLS、ACME 验证路由及独立证书续期。没有发布新的前端包、提醒 API/Worker，没有修改钱包、合约、订单或资金规则；提醒强制绑定保持关闭。

## 已发布配置

- `/etc/nginx/sites-enabled/feedengine`：新增 443 默认 IP 虚拟主机监听、IP 证书及 ACME 验证路由。保留全部原有路由。
- NST HTML 增加 `Content-Security-Policy: upgrade-insecure-requests`，兼容原包内的 HTTP API 地址，不改静态包。真实无钱包浏览器已验证 HTTP 输入请求经 TLS、443 端口传输。
- 独立 Certbot 5.8.0：`/opt/nst-ip-acme/venv/bin/certbot`。原 `/usr/bin/certbot` 2.9.0 和原 certbot.timer 保留。
- 生产证书目录：`/etc/nst-ip-acme/production/live/nst-public-ip/`。私钥仅保存在服务器，交付包只包含公开证书。
- `/etc/systemd/system/nst-ip-cert-renew.service` 和 `.timer`：每天 UTC 00:00、12:00 检查，附加最多 30 分钟错峰。相当于北京时间 08:00、20:00 开始的检查窗口。
- 续期显式使用 `--no-random-sleep-on-renew`，避免 Certbot 内部随机等待超出服务超时；错峰由 systemd timer 管理。
- 续期成功后执行 `/opt/nst-ip-acme/reload-nginx.sh`，先 `nginx -t` 再 reload。

证书当前有效期：北京时间 2026-10-25 19:38:01 至 2026-11-01 11:38:00，SAN 为 `165.154.40.91`；以后续期会自动变化。

安装隔离 venv 时系统补装了 python3-venv 及对应 Python 3.12 补丁依赖；没有替换原 Certbot。回滚不卸载这些依赖，避免影响共享系统环境。

## 检查命令

```sh
sudo nginx -t
systemctl status nst-ip-cert-renew.timer --no-pager
systemctl show nst-ip-cert-renew.service -p Result -p ExecMainStatus
sudo /opt/nst-ip-acme/venv/bin/certbot renew --dry-run --run-deploy-hooks --no-random-sleep-on-renew --cert-name nst-public-ip --config-dir /etc/nst-ip-acme/production --work-dir /var/lib/nst-ip-acme/work --logs-dir /var/log/nst-ip-acme/production --deploy-hook /opt/nst-ip-acme/reload-nginx.sh
curl --fail https://165.154.40.91/nst/orders
```

验收：严格证书校验、SAN、页面和 JS/CSS、健康接口、真实浏览器安全上下文、CSP 升级、续期模拟、定时任务和另一个域名的 HTTPS 均通过。浏览器测试未连接钱包，未签名或发送交易。

首次切换 HTTPS 属于不同网站来源，需要重新连接钱包；没有迁移或清除 HTTP 来源下的本地数据。

## 回滚

原配置及完整静态文件基线保存在服务器 `/var/backups/nst-ip-https-20261025/`。回滚前校验当前 Nginx 哈希，若已有其他编辑则停止，避免覆盖。

本机双击 `rollback.bat` 只做只读预检。明确恢复原 HTTP-only IP 配置时执行：

```powershell
.\rollback.bat --apply
```

脚本通过原有服务器凭据文档连接；凭据不在本交付包内。恢复原 IP 站点配置、验证 Nginx 后 reload，并停止本次新增的证书续期 timer。保留证书、独立工具及审计备份，不触碰其他域名或业务服务。

已在正式启用 TLS 前实测一次完整回滚并恢复基线哈希；TLS 启用后再次通过回滚预检。最终保留的是 HTTPS 已启用状态。

## 后续提醒部署

SMTP 和 TG 仍待用户准备。后续提醒服务公开地址使用 `https://165.154.40.91`；完成真实渠道和链上事件验收前，不开启 `ALERTS_BINDING_REQUIRED`。
