# 动态喂价发布回滚

本次仅新增测试档位 ID 3、二次确认和成交初始喂价记录。代理地址不变，原档位保留。原有未发布资金规则未带入网页。

所有命令从 `F:\Unstandardized_Products\NST` 执行。默认仅预检，不撤销已发布版本。

## 本地源码

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .tmp-deploy/dynamic-feed-20261013/rollback.ps1
# 确认撤回后加 -Apply；只恢复本次前保存的原始文件，保留此前已有修改。
```

已在独立目录执行补丁重放、实际回滚和 SHA-256 比较，13 个文件全部恢复原始状态。

## 网页与后端

```powershell
node .tmp-deploy/dynamic-feed-20261013/rollback-remote.cjs
# 确认撤回后加 --apply；从 release.json 和 backend-release.json 读取备份。
```

网页备份 `/opt/nst/app/frontend.backup-20261013-232111`；后端备份 `/opt/feedengine/backups/nst-dynamic-20261013-1791904038`。后端只恢复 6 个白名单文件，仅重启 feedengine-backend；两个 keeper 不操作。后续文件若变化，哈希检查将中止回滚，保护新修改。

## 测试网合约

```powershell
node node_modules/hardhat/internal/cli/cli.js run --no-compile --network bscTestnet --config .tmp-deploy/dynamic-feed-20261013/hardhat.config.ts .tmp-deploy/dynamic-feed-20261013/rollback-chain.ts
# 确认撤回后设置 $env:NST_DYNAMIC_ROLLBACK='true' 再执行；完成后 Remove-Item Env:NST_DYNAMIC_ROLLBACK。
```

只在没有新增 Feed 请求、当前实现和旧实现哈希一致时允许降级。新增 ID 3 请求后应使用保留新枚举的兼容回滚实现，避免历史记录解码问题。线上只验证预检，未执行降级交易。

## 发布验收边界

用户钱包真实发起、扣费、后端接单、单人回传的线上业务闭环尚待用户测试。合约本地测试覆盖实际 1 USDT 转账及单人共识回传；线上升级回执、配置、字节码、静态资源和服务健康已经核实。浏览器线上页面观察超时已单独记录，组件预览交互验证通过。
