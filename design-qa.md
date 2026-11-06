# Holding Details Design QA

- Reference: `codex-clipboard-b2243c08-78c2-4e76-af66-804867cad563.png`
- Target: My Orders holding details, lower section.

## Implemented

- Replaced the vertically stacked fee detail records with a compact four-column fee table.
- Added a fee total row and kept long content inside a horizontal overflow boundary.
- Replaced the generic valuation record panel with a compact seven-column valuation table.
- Removed the separate margin record panel from the reference-aligned lower section.
- Preserved the existing margin-call progress and rules layout.

## Verification

- TypeScript and Vite production build passed.
- Responsive table widths and overflow constraints were checked in source.
- The authenticated holding state cannot be opened in the available in-app browser because no wallet session is available.

Final result: blocked

---

# Quote Conditions Design QA — 2026-10-04

Scope: inquiry and quoting modules only. Prior holding-details QA above is preserved; its acceptance state is not changed by this release.

## Source and comparison

- Reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-0bb841ce-ff7e-4d43-ada7-d102057d7cc6.png
- Decision-icon reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-65fc535e-437c-452b-8dd5-ea42becc9273.png
- Desktop frame: 865 x 523; mobile frame: 390 x 844. Desktop reference and final implementation were inspected together.
- Actual production QuoteConditionRow and QuoteTradeInfo components are rendered in the local interactive fixture; its header/navigation/test state are fixtures, not connected wallet data.
- Evidence: F:/Unstandardized_Products/NST/.tmp-deploy/quote-design-20261004/desktop-results.png, desktop-pending.png, desktop-seller.png, mobile-pending.png, mobile-seller.png.

## Fidelity and iterations

- Border: common 1px row border and 7px radius for buyer/seller; selected quote uses green border and subtle green surface. Shared order frame and full-width bar replace disparate rounded/glowing controls.
- Layout: seller, quotation time, compact metrics, parameter/decision controls, right decision status; one selected-quote trade information panel below the records. Historical records remain expandable, preserving lifecycle/history requirements.
- Typography: existing Inter/Chinese system fallback retained; quote title 14px semibold, metadata/metric labels 11px, values 14px. Row height and dense dividers adjusted after screenshot comparison.
- Color: reference dark blue-green surfaces, muted labels, mint acceptance, red rejection; disabled controls subdued. Existing order progress and permissions are preserved rather than reconstructed from the screenshot.
- Icons: installed Phosphor fill check-circle/x-circle and caret-down, with real SVG rendered inside library shadow DOM. No custom SVG illustration or raster substitution.
- Iteration 1 fixed action buttons stacking vertically at desktop width; iteration 2 tightened row spacing and fixed the narrow fixture header button wrapping.
- Content: untouched quote decision slot is blank, not pending/temporarily locked. Only quote status 1/2 gets the requested decision badge. Expired/cancelled records keep real status inside parameter details/history and are not called rejected.
- Mobile: metric blocks wrap, actions stay usable, actual button heights 40px; no horizontal overflow (scrollWidth 375 <= viewport 390). Desktop scrollWidth 850 <= viewport 865.

## Interactions and evidence

- Pending fixture: decision text ["", ""], no trade information panel.
- Mock rejection followed by mock acceptance: ["已拒绝 · 已失效", "已接受 · 已锁定"], processed controls disabled, one trade panel.
- Parameter details and quote-list expand/collapse tested through browser controls.
- Seller view uses the same row frame/metrics/trade panel, omitting buyer-only acceptance/rejection buttons.
- Desktop DOM: both row borders 1px/radius 7px; three library icons svgReady=true; no captured error/warning logs.
- Component tests and page integration tests cover unacted, accepted, rejected, expired, cancelled, unknown states and confirm actual handler gating is retained.
- No real wallet signature/USDT transfer was submitted. Browser acceptance covers real rendered shared components with explicit mocked state, not a completed connected-wallet transaction.

Scoped quote-module final result: passed

---

# Seller quote collapse QA — 2026-10-04

Scope: add the requested master collapse and independent quote/trade folds; do not redesign unrelated order metadata, transaction progress, currencies or eligibility rules.

## Source and rendered evidence

- Expanded reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-2374337c-6a19-4fde-a097-62aded5d1858.png (864 x 518).
- Collapsed reference: C:/Users/MT/AppData/Local/Temp/codex-clipboard-0b17d243-154e-42ab-8f29-9fe93a3bf027.png (864 x 147, card-only crop).
- Actual shared production components in an interactive mock fixture: http://127.0.0.1:43405.
- Desktop viewport 864 x 518 CSS px; screenshot content 849 x 518 due to browser scrollbar. No bitmap resampling; comparison uses app/card regions at CSS density 1.
- Evidence under F:/Unstandardized_Products/NST/.tmp-deploy/quote-collapse-20261004/: expanded.png, collapsed.png, collapsed-card.png, independent-panels.png, mobile.png, browser.json.
- Expanded reference/render and collapsed reference/card crop inspected in the same comparison call. Actual root card headers/progress contain existing extra metadata; fixture uses a representative compact header. This is not claimed as full authenticated-page pixel equivalence.

## Required surfaces and interaction checks

- Fonts: retained existing Inter/Chinese fallbacks; summary labels 11px, values 14px semibold; readable at mobile width and no clipped controls.
- Spacing/layout: common thin borders and 7px radius; persistent four-column direction/notional/quote time/expiry summary, two columns on mobile. Master toggle stays in the header next to existing actions.
- Colors/tokens: retained last release's dark blue-green/mint palette; screenshot cyan tint is not used to recolor unrelated app controls. CNY stays CNY per the confirmed price-unit rule, not the screenshot's RMB label.
- Assets/icons: existing Phosphor caret icon, rotated according to open/closed state; no generated/custom illustration required.
- Copy: clear expanded/collapsed accessible button labels; no change to actual funds or quotation status records. Seller price-confirmation/rejection controls remain in the trade panel.
- Master collapsed: only header/actions and four summary fields visible; detail and trade bounding-box heights are zero and price-confirmation controls are absent from the accessibility tree.
- Inner quote/trade can fold independently. Closing trade hides its transaction buttons. Master close/reopen retains the trade panel's previously closed state because children stay mounted beneath a hidden wrapper.
- Keyboard semantics: button controls with aria-expanded and explicit labels; master stops click bubbling and only invokes its supplied UI callback once.
- Mobile 390 x 844: scrollWidth 375 <= viewport 390, no horizontal overflow.
- Console warnings/errors captured: none.

## Comparison history

- Initial fixture metadata wrapped into an extra desktop row, increasing header density; removed unnecessary whole-header width reservation while preserving title/action separation. Recaptured expanded.png and collapsed-card.png at the same desktop viewport.
- The requested fold boundary and retained summary match the two reference states. Existing lifecycle progress, parameter comparison, metadata, CNY unit and role permissions are intentionally preserved in production; no screenshot-driven chain-state modifications.
- P3: exact header metadata wrapping and mock-vs-real string lengths may differ. No actionable P0/P1/P2 collapse/interaction issue remains.

## Remaining test gap

- Browser interaction uses real production view components with explicit mock data. No connected-wallet signing, cancellation, archival or transfer was submitted; this QA does not constitute real-wallet business acceptance.

Scoped quote-collapse final result: passed

---

# 询价 / 报价模板核对 — 2026-10-10

Final result: passed

范围仅为本次询价、报价模板。上方旧持仓 QA 的验证边界保留，不被本次结果覆盖。

## 参考及方法

- `.tmp-deploy/quote-template-20261010/references/buyer.png`：865 × 521。
- 同目录 `seller.png`：864 × 518；`current.png`：修改前页面。
- 1740 × 600 视口内左模板、右同尺寸 iframe 并排；模板没有拉伸。
- 预览导入产品实际共享组件及 UI 控件，保留真实页面的嵌套列表层；示例资产、金额和时间仅用于本地对照，不发布到产品。

## 发现与修正

1. P1：额外状态进度块改变模板层级。询价、报价卡内移除；实际提交期间的步骤提示和重试入口保留。
2. P2：标题、筛选、报价行偏高，逻辑 margin 造成多余间距。收紧高度，统一 margin-block、圆角、边框、分隔线、列表 gap。证据 `buyer-comparison-1.png` → `buyer-comparison-final.png`。
3. P1：默认展开模块首次点击未收起。修正默认值及 toggler；询价报价列表默认展开，首次点击即可折叠。
4. P1：真实页面的参数表仍默认展开。参数对比和完整详情都受“更改参数详情”控制；AST 测试确认真实 JSX 的条件祖先，而非只检查文案。
5. P2：预览少了一层真实列表，行间距不一致。加入真实列表嵌套并显式定义 gap，复查截图。
6. P2：768px 标签换行过碎。平板下指标与操作分行；保证金率标签恢复到 15px 单行。证据 `buyer-tablet-final.png`。
7. P2：报价成交价缺少来源和回传时间。读取已有资金索引 `InitialFeedPriceReady` 事件；没有证据时明确显示待核验 / --。按钮按模板左拒绝、右接受。

最终没有剩余 P0/P1/P2 模板问题。

## 必查表面

- 字体：保留现有字体栈；紧凑标题、元信息、指标和价格分级。价格保留 0.0001 精度，币种独立一列。
- 布局：三行订单头、右侧操作、报价条件框、四栏成交信息；整卡收起保留方向、名义本金、报价时间、到期时间。
- 颜色：按用户要求维持当前配色；接受、拒绝、待喂价保留语义色，不照搬青色按钮。
- 文案：未处理结果栏留白；只有已选报价显示成交信息。报价编号不因接受状态重排。
- 图标 / 资产：沿用 Phosphor 图标库，无自绘 SVG、CSS 假图标或新位图。模板编辑选中点不属于产品内容。
- 交互：整卡、我方报价、成交信息独立折叠；参数入口可用；保留账号、状态、到期、busy 限制。预览动作只改变本地状态，不提交链上交易。
- 可访问性：button、aria-expanded、显式折叠名称及结果区域语义保持。手机操作合理换行。
- 响应式：865 / 864 桌面，768 × 800 平板，390 × 900 手机。平板与手机 scrollWidth 均等于视口宽度。
- 控制台：旧标签在 07:09:11 UTC 有一条来源不明的 MutationObserver 观察错误，项目组件没有该调用。新建干净标签复测及交互后 error/warn 为 `[]`；旧错误未当成零错误隐瞒。

## 用户确认后的有意差异

1. 计数为有效报价＋已选报价，不计已拒绝 / 已取消 / 已过期。因此一拒绝一选中显示 **1/5**，与模板 2/5 有意不同；下单容量规则不变。
2. 产品显示实际币种、金额和日期，不写死模板 RMB、65,000 或期限。
3. Feed 完成后不新增卖方确认期限；模板示例计时不构成业务倒计时。
4. 手机 / 平板合理换行；颜色保持现状。

## 最终证据

`.tmp-deploy/quote-template-20261010/`：

- `buyer-comparison-final.png`、`seller-comparison-final.png`：模板 / 实现并排。
- `seller-collapsed.png`：整卡收起及四栏摘要。
- `buyer-interaction.png`：拒绝 / 接受后的结果、1/5 计数。
- `buyer-mobile.png`、`seller-mobile.png`、`buyer-tablet-final.png`：响应式。
- `modified-tests.json`、`stage-tests.json`：34 项展示测试；`lifecycle-tests.json`：49 项生命周期与大厅回归；均记录字面输出与退出状态。
- `typecheck.json`、`stage-typecheck.json`、`stage-build.json`：类型与构建。

验证共享组件、浏览器预览和真实页面接线，不等于真实钱包成交验收。没有代用户签名、下单、接受价格或扣费。构建的 chunk 大小 / Browserslist 陈旧警告保留，未扩大到依赖更新。

## 2026-11-06 · 买方和卖方大厅紧凑卡片

- 参考图：`codex-clipboard-418186a5-3262-43c1-add1-742dfd387267.png`（864 × 146 px）。同尺度对照见 `.tmp-deploy/hall-compact-20261106/comparison.png`：上为参考，下为买方、卖方实装共享卡片。实现截图为 865 × 289 px，浏览器视口 1280 × 720，按卡片区域截取，无缩放。
- 参考状态：自己的买方询价、不可对自己报价；另测卖方可成交状态。买方示例字段与参考一致，卖方显示自身费率、保证金和操作。交易数据使用测试夹具，生产页面仍使用原有数据来源。
- 字体沿用项目字体，标题、次要信息和数值分层；桌面标签和值同行、四列两行，卡片高 133 CSS px。延续参考的深色边框、红色倒计时和黄色保证金重点。参考不含插画或图标，无替换资产。
- 窄屏截图 `.tmp-deploy/hall-compact-20261106/narrow.jpg` 使用约 386 CSS px 卡片，字段两列，长标签及操作区可换行，无横向溢出。没有强行把参考的四列挤进窄屏。
- 点击买方详情和卖方选择成交的预览按钮，分别触发对应事件；自己的询价按钮保持禁用。浏览器无控制台错误；没有签名或提交交易。
- 预览采用实际共享组件及项目样式；真实钱包成交不属于本次布局验收。对照未见阻断性偏差。

final result: passed
