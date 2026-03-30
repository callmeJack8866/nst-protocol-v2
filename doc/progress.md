# NST Protocol Progress

## [2026-03-30 22:31 CST]

**[Status]**: Done  
**[Changes]**:  
1. **Custom Error Migration 完成** — 所有 14+ 合约的 `require(condition, "string")` 已替换为 Solidity custom errors
2. **命名碰撞修复** — 解决了 `error` 与 `event` 同名的编译错误：
   - `PointsManager`: `AirdropEnded` → `AirdropAlreadyEnded`
   - `FeedProtocol`: `FeederBlacklisted` → `FeederIsBlacklisted`
   - `VolumeBasedFeed`: `RequestExpired` → `RequestHasExpired`
   - `NSTTimelockController`: `OperationCancelled` → `OperationWasCancelled`
3. **De Morgan 逻辑反转修复** — 修复了自动化脚本产生的 11 处逻辑反转 bug：
   - `!= A || != B` 应为 `!= A && != B`（OR 条件的 require 否定）
   - `< min && <= max` 应为 `< min || > max`（范围校验的 require 否定）
4. **OptionsCore 构造函数扩展** — 新增 `_seatManager` 参数以匹配测试 fixture
5. **测试套件迁移完成** — 42+ 处 `revertedWith("string")` 更新为 `revertedWithCustomError(contract, "ErrorName")`
6. **编译通过** — 14 Solidity 文件全部编译成功
7. **101 测试全通过** — 从 ~100 失败修复到 0 失败

**[Next Step]**: 部署到 staging 环境进行集成验证
