# NST Frontend Progress Log

## [2026-04-07T16:34:00+08:00]
**[Status]**: Done
**[Changes]**: 创建表单流 (CreateBuyerRFQ & CreateSellerOrder) 重构
- **取消分布向导 (Destroy Wizard)**: 抛弃了原有繁冗的五步垂直菜单导航，改为全局一体化滑动布局。
- **拆分主副视窗**: 构筑了经典的 Dex 交易框架，将左侧拓宽留给连串 `SectionCard` 输入组件流，将原第 5 步的内容提权至右翼，打造「独立记账悬浮台」。
- **组件融合并统一**: 利用 `FormField` 与 `PillTab` 封装各种下拉选择，特别是将繁杂的风控引擎/分红逻辑选项一律归一化处理。成功界面直接对接 NST 原生深色大 `SectionCard` 宣告，抹平 Web2 后台感。
- **即时算账系统**: 数据结构解耦，每修改左侧任一数字或边界值，右侧悬浮记账本实时预估期权费极限、手续费和抽水比。

**[Next Step]**: 用户界面主要交互页面（大盘、买卖厅、买卖建单表）的“黑、蓝、翡翠”暗黑拟态金融化目标全线收尾并确认编译通过。

## [2026-04-07T16:28:00+08:00]
**[Status]**: Done
**[Changes]**: 双轨大厅 (BuyerHall & SellerHall) 平行化重组与 UI 升级
- **共享大盘质感**: 将 `BuyerHall` 和 `SellerHall` 的头部全部更新为 `<SectionCard>` 与横向 `<StatCard>` 的组合，替代了原来寒酸的数字显示。
- **废除手写过滤器**: 原本散落在页面上的原生 `div+button` 筛选器群组，全部对接到了严谨规范的 `<PillTab>` 组件（即连体胶囊形导航签）。
- **专业化的强平/核准窗 (Modals)**: 两个业务流深处的弹窗被彻底重制：
  - 核心只读信息卡槽改为暗色的 `<StatCard>` 块展现，消灭了生硬的线框。
  - 买方查看承接订单的流式结构全面启用 `StatusBadge` 控制过期和警报点，并配合由 `variant="ghost"` 到 `"primary"` 的重构，让取消、接受流变得明晰。 
  - 卖方设置自动强平阀门的选择器，彻底消除了默认边框，换用深不可测的 `obsidian` 类组件与暗部亮色 `border-emerald` 来展示选中状态。
- **构建通过**: 修复了 `<GhostButton>` 在不同层级中 `export` 断层的问题，补充了 `SectionCard` 的点击隧道 (Tunneling)，并成功使 TypeScript 编译复通。

**[Next Step]**: Frontend 的核心功能页面与重构风格已经完全一致，NST Finance 体系确立！
