# NST 交易提醒 V1

独立 API / Worker + Prisma 5.22 / SQLite。只读 BSC Testnet，不持有资金操作私钥，不修改 NST 合约或 FeedEngine。建议 Node.js 20.19+。尚未准备 SMTP、官方 TG 机器人及 HTTPS 时，不启用强制绑定。

## 本地安装与运行

从 `F:\Unstandardized_Products\NST\services\trade-alerts` 执行：

```powershell
npm.cmd ci
node scripts/generate-keys.cjs
npm.cmd run generate
npm.cmd run migrate
npm.cmd run build
npm.cmd test
npm.cmd run start:api
# 另一个终端，同一目录
npm.cmd run start:worker
```

`generate-keys.cjs` 仅在 `.env` 不存在时创建独立密钥，不打印私钥；输出的公有 JWK 用于前端固定公钥。不要将 `.env`、数据库、联系方式、验证码或机器人 Token 提交到 Git。API 默认只监听 `127.0.0.1:3012`。

Vite 已将 `/nst-api` 代理到本地 API。将 `frontend/.env.alerts.example` 中的变量加入对应构建环境。`VITE_ALERTS_ENABLED=false` 时交易入口完全不依赖提醒服务。启用后，服务端 `ALERTS_BINDING_REQUIRED=false` 仍不要求新交易绑定。

## 配置与上线前置条件

填写 `.env.example` 中的独立配置：

- `DATABASE_URL`：专用 SQLite 路径，生产使用 `file:/opt/nst/alerts/data/alerts.db`，不得指向其他业务数据库。
- `PUBLIC_WEB_URL`：网站 HTTPS 根地址，不带 `/nst`；`ALLOWED_ORIGINS` 与网站实际 Origin 一致。通知自动附加 `/nst/orders?...`。
- `CONTACT_ENCRYPTION_KEY`、`ATTESTATION_PRIVATE_KEY`：前者加密联系方式，后者签发五分钟就绪凭证；不可使用钱包资金私钥。持久备份，丢失加密密钥后无法恢复联系方式。
- SMTP 主机、端口、TLS、账号、授权密码、发信地址；配置 SPF/DKIM/DMARC，真实验证验证码与交易邮件可接收。SMTP 接受不表示已读或保证进入收件箱。
- 专属机器人 Token / 用户名，先用官方 BotFather 创建；Worker 核对 `getMe` 身份并检查没有 Webhook，不自动删除其他机器人 Webhook。
- RPC、Core / Settlement / Feed 合约白名单、可选 Volume / MarginRiskReader、明确的启用区块。仅 chainId 97，默认三确认、100 区块一批，不扫描创世历史。RPC 必须支持所需历史区块读取。
- `ALERTS_RPC_URL` 负责日志与区块读取；可用 `ALERTS_STATE_RPC_URL` 单独配置确认区块的状态读取，默认沿用前者。两端均核对 chainId，取较低链高减去确认数，并核对同高度区块哈希；不会使用 `latest` 状态假冒确认状态。每个请求超时十秒，禁用不兼容的 JSON-RPC 批处理。
- 未配置 MarginRiskReader 时补足金额明确为待核验，不用锁定保证金伪装风险比率；API/Worker 不参与链上扣罚。

先保持 `ALERTS_ENABLED=false`、`ALERTS_BINDING_REQUIRED=false`、`ALERTS_LIVE_ACCEPTANCE_CONFIRMED=false`。配置完成后可先开启 `ALERTS_ENABLED=true` 做自愿绑定与测试；至少一个渠道真实验收后，再将另外两个标志设为 true，并使用固定公钥和 `VITE_ALERTS_ENABLED=true` 构建前端。

## 接口（外部统一前缀 `/nst-api/v1`）

- `GET /policy`：公开能力和启用状态，不返回密钥；`GET /health` 位于 `/nst-api/health`。
- `POST /auth/challenge {address}` → `{id,message}`；`POST /auth/verify {id,message,signature}` → 七天随机 Bearer 会话。签名仅用于提醒身份，无交易/授权。
- `GET /channels` → 脱敏绑定状态及五分钟签名证明。
- `POST /channels/email/start {email}`；`POST /channels/email/verify {id,code}`。六位码十分钟有效、五次尝试、重发六十秒。
- `POST /channels/telegram/start` → 一次性链接；`GET /channels/telegram/:id` 查询脱敏候选账号；`POST /channels/telegram/confirm {id}` 最终确认。
- `DELETE /channels/:kind`；`POST /channels/:kind/test` → 排队状态，非送达。
- `GET /deliveries`：当前钱包最近记录；`GET /orders/:chainId/:orderId`：相关交易方记录。未选中报价钱包仅查看自己的任务；对方联系方式和内部投递错误不外泄。

除公开策略及登录外，接口要求 `Authorization: Bearer TOKEN`。钱包身份由会话取得，忽略客户端自称的钱包。失败只返回有限错误码，不回显联系方式或原始传输错误。

## 后台语义与监控

Worker 独立于浏览器。事件 / 快照 / 待办同事务落库，Outbox 唯一键和租约防重复。发送前重新核对链上状态、期限和当前渠道版本。初始 / 催办每周期各一次，剩余十分钟催办；窗口短于二十分钟取中点；首次已临近时合并。动态价格与追保十秒合并。

`sent` 只表示供应商确认，`unknown` 表示可能已发送但回执中断，不自动重发。明确临时失败按 30 / 120 / 300 / 900 秒退避；过期或已处理任务停止。进程在外发后崩溃恢复为 unknown；外发前崩溃才重排。两种渠道独立，不因单边故障阻塞交易。

监控 `/health`、`/v1/policy` 的 workerHealthy、chainHealthy、deliveryHealthy、telegramHealthy、syncLagBlocks 和 Outbox 的失败 / unknown / 租约。Worker 的同步、发送、TG 长轮询和进程心跳独立运行；任一阶段失败不阻塞其他阶段，也不据此虚报全链路健康。阶段心跳 90 秒有效，同步未追平时 chainHealthy 为 false。错误日志只记录阶段、受限错误码、RPC 方法及重试间隔，不输出请求 URL、联系人、令牌或异常全文。失败按 2、4、8、16、30 秒退避，同一阶段最多每 30 秒输出一次错误。

补扫仍从持久化游标的下一块开始，逐段核对链上区块并提交。`ALERTS_BLOCK_BATCH` 范围为 1–50000，默认 100；仅在实际验证节点支持后提高。`ALERTS_RPC_INTERVAL_MS` 控制同一进程内同端点读请求的最小间隔，默认 0，公共节点按实测限额设置（本次测试配置 1000 毫秒）。存在积压时批次之间等待 100 毫秒，追平后每 5 秒扫描；历史重放期间不重复运行当前状态的全订单初始化/核对，发送前仍独立重读当前链上状态。不重置游标，不跳过报错区间，不把未确认状态当作成功。同步可用节点是运行条件，进程存活不等同于同步已恢复。

TG 普通 Start/help、无效或过期链接、重复 Start 均给出说明；同一链接首次领取的私聊账号不得被覆盖。确认后保留消费标记以解释重复 Start，仍由钱包会话最终确认，重复确认被拒。网站生成链接后每 2 秒检测账号，短暂故障后 5 秒重试；收到账号、到期或认证失效后停止，隐藏标签页暂停请求，切换钱包/链接或卸载后丢弃旧响应。自动检测不会签名或自动完成绑定。

初始化通过 OrderBook 的买方/卖方钱包订单索引恢复当前有效待办，合并去重后分页读取；不再对全网每一个订单逐条读取。每轮最多检查 10 个索引 ID、读取 2 个完整活动状态，已结束订单只读基础状态；周期核对每轮最多 2 个快照，避免单轮占用过久。绑定版本变化时重新加载该钱包集合；初始化失败不提前标记完成，新链事件仍通过顺序游标重放处理。

Gmail SMTP 配置保持不变；绑定邮件主题为“NST 邮箱绑定验证码”，业务邮件仍为“NST 交易提醒”。主题区分不保证邮件进入收件箱。

开启强制门槛前必须演练 API 故障：有效五分钟证明可继续新交易，已失效或无证明仅暂停新交易；确认价格、补款、行权、取消和结算始终放行。

默认未知标的币种显示 `--`；A 股按交易所元数据显示 CNY。金额只使用相关链上记录，不将池内结算记为钱包到账。旧订单无确认期限则不添加期限或催办。

NST 标的价格和喂价字段按实际合约的 18 位精度格式化，与前端转换规则一致；不能按两位小数直接缩放原始整数。

公共节点可能限流或只保留短期状态。长时间停机后的历史回补需要支持相应历史状态的节点；读取失败会停止该批同步，不能通过跳过业务游标或回退到未确认状态来宣称成功。2026-10-25 的 #232 验收证明取消事件、双渠道投递、重复事件及短时间重启去重；不代表初始喂价、追保、行权、结算及长期停机回补均已完成真实业务验收。

## 部署、备份和回滚

API 和 Worker 使用专属目录、服务账号和数据库。运行 `node scripts/backup.cjs` 做一致性 SQLite 备份（不可只复制 WAL 模式下的主文件）；然后 `npm ci`、生成客户端、`npm run migrate`、`npm run build`。使用 `nginx.conf.example` 配置同源 HTTPS 代理，保持 `/nst/` 路由不变。

```sh
pm2 start ecosystem.config.cjs
pm2 status nst-alerts-api nst-alerts-worker
```

只管理 `nst-alerts-api` 和 `nst-alerts-worker`，不要 `pm2 restart all`。回滚先将前端提醒门槛关闭，再停止 `nst-alerts-worker`；保留 API 只读查询和绑定、审计数据库。恢复前一个静态发布包，不执行删库或破坏性逆迁移，不影响原 keeper。密钥轮换需先解密迁移现有联系方式，不能直接替换加密密钥。

## 真实验收清单

两种渠道分别验证：绑定、更换、解绑、测试消息；关闭网站仍收消息；初始价格确认、行权、动态价格、追保与解除、取消与结算；两渠道一侧失败；短窗口中点催办；处理后停止旧提醒；钱包/网络不符的深链接只提示切换。供应商缺失时仅完成本地和受控传输测试，不标记真实投递或生产启用完成。
