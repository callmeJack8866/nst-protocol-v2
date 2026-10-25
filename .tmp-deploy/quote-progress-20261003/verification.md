# Quote state and order-progress verification

## Result
Published the scoped frontend change at http://165.154.40.91/nst/ . Final entry `/nst/assets/index-cV9oglJP.js`, SHA256 `4cbb907026016895ddd1e946b64accb7de4016f046b787c985ad2fd69aa9e792`; page and entry HTTP200, served bytes identical to the isolated release build. See `release.json` and `frontend-deploy.log`.

Changed branch: `getBuyerQuoteLifecycle` now checks Cancelled/Rejected/Expired quote states before parent Feed/confirmation/live phases. A cancelled quote cannot become temporarily locked; accepted quotes do not expire merely because their old quote deadline passed. Genuine active alternatives are labelled waiting on the selected quote, not falsely cancelled.

Page changes: status/next-action/phase-limit/role-action panel; five-stage progress; selected, active-alternative and historical quote groups; cancelled/history records read-only with accept/reject controls absent; full history retained beyond the former first-five slice. Initial quote price labelled Feed initial reference price before seller confirmation. Existing holdings sidebar retained unchanged.

## Read-only chain evidence
Public testnet RPC, chain97, block134621050, `getOrder(215)` and `getQuotes(215)`:
- Parent order status10 (CANCELLED), strikePrice65000.
- Quote122: status4 (Cancelled), premiumRate500 bp, seller0x32EbcC7e4404e4a277AE983F29ECA94BbFFF10F4.
- Quote123: status1 (Accepted), premiumRate400 bp, same seller.
The visual fixture explicitly recreates the screenshot's earlier MATCHED stage; it is not the current #215 on-chain state and does not restore the cancelled order.

## Exact baseline and modified execution
Working directory: F:/Unstandardized_Products/NST.

Baseline command: `node --experimental-strip-types .tmp-deploy/quote-progress-20261003/check.mjs --baseline`
Input: order `{status:2,strikePrice:65000}`, quote `{quoteId:122,status:4,premiumRate:500,expiresAt:1790539271}`, now1790535817.
Literal output:
```json
{"mode":"baseline","input":{"order":{"status":2,"strikePrice":65000},"quote":{"quoteId":122,"status":4,"premiumRate":500,"expiresAt":1790539271},"now":1790535817},"output":{"quoteStatus":"暂时锁定","feedStatus":"未开始","canBuyerAct":false,"selected":false,"locked":true}}
```
Exit0. Full stdout/stderr in `baseline.log`; original byte hashes in `files.json`.

Modified command: `node --experimental-strip-types .tmp-deploy/quote-progress-20261003/check.mjs`
Same input. Literal output:
```json
{"mode":"modified","input":{"order":{"status":2,"strikePrice":65000},"quote":{"quoteId":122,"status":4,"premiumRate":500,"expiresAt":1790539271},"now":1790535817},"output":{"quoteStatus":"已取消","feedStatus":"未开始","canBuyerAct":false,"selected":false,"locked":false}}
```
Exit0, `modified.log`.

Regression command: `node --experimental-strip-types --test test/quote-selection-lifecycle.test.mjs test/order-progress.test.mjs test/seller-quote-lifecycle.test.mjs test/seller-order-sync.test.mjs test/my-order-tab-routing.test.mjs`
Literal totals: tests49, pass49, fail0; exit0. `regressions.log` covers all order phases, history terminal priority, active alternatives, minimum price readiness, no invented confirmation timer, chain acceptance timer, both wallets, public seller listing and cancelled parent.

Build commands: `npm --prefix frontend run build` and `npm --prefix .tmp-deploy/quote-progress-20261003/stage/frontend run build`; both exit0. Exact runtime invocations, literal outputs, working directories and exit statuses for all package checks are in `commands.json`. Both build logs retain existing bundle-size and outdated Browserslist warnings.

Render command: `node .tmp-deploy/quote-progress-20261003/render-check.cjs`, exit0:
```text
ACTUAL_PAGE_JSX_RENDER_OK: cancelled quote 122; selected quote 123; history collapsed; accept/reject hidden; buyer/seller next action; feed countdown 09:30; no confirmation timer.
```
Actual React component and actual quote-group page JSX rendered; helper metadata/sidebar values are fixtures. Browser checked disclosure, desktop/mobile overflow=false and console errors=[]; screenshots buyer-final.png, buyer-mobile.png and seller-full.png. Design comparison/iteration record: stage/frontend/design-qa.md.

## Release scope
Stage starts from the previously deployed funding-ledger frontend, not the root's pending initial-timeout changes. `release-scope.json` verifies only MyOrders.tsx, OrderProgressPanel.tsx, orderProgress.ts and quoteSelectionLifecycle.mts changed. Existing funding and wallet sources unchanged. Chain addresses unchanged; existing initialFeedDeadline getter is only read to display initial Feed timing.

No contract upgrade, keeper change, API restart, fund transfer or new seller-confirmation timeout in this release. Backend PID612257, initial-feed keeper PID920 and margin-keeper PID388644 unchanged. **Previously identified initial-Feed timeout contract/keeper defect remains pending deployment; this frontend change does not repair that on-chain cancellation path.**

## Four delivery roles and rollback
- Modified deployable artifact: `frontend.tgz`, SHA25682aea5ca4299ad87067b3770d8fe3f64a980ca8523d1563a5f5c13692edcb5d0.
- Source artifact preserving the current dirty-workspace baseline: `modified.tgz`, SHA256b8299cecd4ef729ee300349ce2ee787919112c6d6bc2b58710e1ea51fb4a4777.
- Diff: `change.patch`, compares only this task against preserved pre-change files rather than repository HEAD.
  Checked against the isolated restored baseline with `git apply --check --directory=.tmp-deploy/quote-progress-20261003/rollback-rehearsal .tmp-deploy/quote-progress-20261003/change.patch`; exit0, `PATCH_APPLY_CHECK_OK`.
- Verification record: this file plus `commands.json` literal machine record.
- Runnable local rollback: `rollback.ps1`; default preflight, `-Sandbox` isolated rehearsal, `-Apply` restores just these edits after modified-hash guards. Restores the prior dirty files, not a whole Git reset.
- Runnable web rollback: `rollback-web.ps1`; default server-backup hash verification; `-Apply` restores only frontend from `/opt/nst/app/frontend.backup-20261003-194051`, retaining the new version separately. Does not change API/keeper processes.

`tar -tzf` reopened both archives, exit0; script records in `commands.json`. Local rollback rehearsal executed and byte hashes checked, exit0: `ROLLBACK_REHEARSAL_OK: prior dirty files restored; only new task files removed in isolated copy`. Restored lifecycle re-executed with `check.mjs --rollback` and reproduces baseline temporarily-locked output. Web rollback preflight executed, exit0: `REMOTE_ROLLBACK_PREFLIGHT_OK /opt/nst/app/frontend.backup-20261003-194051 f40fcf8f235e8098ed57602e65eb07af8a7151a39054e96f1f389e2a64bd9bc5`. Live site was not rolled back.

## Acceptance gap
Signed-wallet end-to-end re-quotation/acceptance/confirmation was not exercised; no business transaction was submitted. Existing #215 cancellation and historical amounts remain untouched. Verify the newly published UI with a currently active order and each participating wallet.
