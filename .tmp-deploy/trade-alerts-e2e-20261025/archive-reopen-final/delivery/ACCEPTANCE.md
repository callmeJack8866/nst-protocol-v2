# NST 交易提醒端到端验收 — 2026-10-25

## 已通过的真实链路

BSC Testnet 订单 #232 的取消交易成功并达到确认块数后，索引器保存规范链事件，生成一个 result 任务；邮箱和 TG 各生成一条发送记录、各发送一次。SMTP 接受凭据和 TG message_id 已留存，用户确认两边实际收到且订单号一致。

- 取消交易：0x1d00324f5932e25361b912c912e8315f0af51f53ce685e4409c89ce0fc9d4112
- 区块：138860320；邮件/TG 两条 Outbox 的 attempts 均为 1。
- 同一规范事件重复输入两次、队列重复执行及 API/Worker 重启后，仍为两条 Outbox、总发送尝试两次，未再次发送。
- 真实回滚演练停止独立提醒服务并撤销其 Nginx 路由，原网站 HTTP/HTTPS 均 200，数据库保留；随后恢复提醒服务，强制绑定仍关闭。
- 自动化测试 53 项通过；生产运行源码/构建哈希与交付文件核对。

## 本轮修复

1. 标的链上价格按 18 位精度解析，6.80 CNY 不再显示为超大数；结算币种不变。
2. 分离日志 RPC 与状态 RPC；使用两个节点较低的确认高度，并核对同高度区块哈希。
3. RPC 超时 10 秒、禁用不兼容的 JSON-RPC 批处理；启动扫描的 OrderBook 读取也走状态节点。
4. 进程退出时销毁两个只读 Provider。

## 资金与范围

独立测试钱包创建后取消订单：创建服务费 1.00 测试 USDT；锁款 0.55 USDT 已从交易 Transfer 回执核实退回。全流程 Gas 0.0001294034 测试 BNB。测试钱包余款已退回，USDT 和 BNB 最终余额均为 0。没有操作现有业务订单、升级合约或发布其他本地前端修改。

取消通知中的资金字段仍标注“待核验”；本次退款金额由独立回执验收证明，不宣称通知已自动解析退款明细。

仅取消路径完成本轮真实端到端验收。初始喂价、追保、行权、结算等路径有自动化覆盖，但未逐项完成真实业务验收。公共状态 RPC 历史保留有限，长期停机后的历史回补需具备历史读取能力的 RPC。当前短时重启恢复已验证，不代表长期回补已通过。

## 当前部署

- HTTPS：https://165.154.40.91/nst/orders
- 独立服务：nst-alerts-api.service、nst-alerts-worker.service
- 发布目录：/opt/nst-alerts/releases/20261025-e2e-v1
- 数据库：/var/lib/nst-alerts/alerts.db
- 配置：/etc/nst-alerts/alerts.env（权限受控，不在交付包中）
- ALERTS_ENABLED=true；ALERTS_BINDING_REQUIRED=false。
- 不含资金操作私钥；邮箱/TG 联系方式加密保存。

## 交付与回滚

`nst-alerts-e2e-release.zip` 只包含独立提醒服务源码、编译产物、配置模板、部署单元及审计证据；不含真实 .env、数据库、会话、密钥或测试钱包日志。

`change.patch` 是本轮相对保存基线的九文件差异，已在隔离目录重放核验。不要直接以此覆盖其他未发布修改。

在本工作区双击 `rollback.bat` 只做只读预检；执行 `rollback.bat --apply` 才停止提醒 API/Worker、关闭提醒开关并恢复原 HTTPS Nginx 配置，保留绑定与审计数据。该入口依赖 Python、Paramiko、相邻 HTTPS 运维目录及本仓库现有服务器凭据文档。凭据文档不随交付包分发。服务端回滚脚本另随包提供；回滚前包含当前 Nginx 哈希保护。

实际回滚与恢复记录分别保存在 `rollback-alerts-rehearsal.json`、`resume-alerts-rehearsal.json`。数据库快照留存在服务器 /var/lib/nst-alerts/backups/ 与 /var/backups/nst-alerts-e2e-20261025/，不在公共交付包中。
