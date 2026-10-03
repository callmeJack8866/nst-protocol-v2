# Holdings layout verification — 2026-09-15

Original MyOrders.tsx SHA256: 7829670A44808D904033A60C19DF126141379F13916CBA63BE0A508354BC7833.
Scope: portfolio selector layout, summary deduplication, margin deadline presentation. No chain/RPC/trade behavior changes.

Baseline: HoldingPortfolioSummary rendered above the detail only on live tab; HoldingContractSummary repeated name, code, structure, order ID and creation time. MarginCallProgress returned null outside margin_call/margin_call_timeout and provided no persistent normal/sync state.

Command: `node --experimental-strip-types frontend/src/utils/marginCountdown.test.ts`
Exit 0. Literal summary: `tests 2`, `pass 2`, `fail 0`.
Inputs: now=1800000000; deadline=now+7122, now+1 tick, expired deadline, normal status, duration 7200, pending_feed_confirm.
Outputs: 01:58:42, 01:58:41, 00:00:00 with expired=true, 未触发追保, 截止时间同步中, 00:00:10.

Command: `node --experimental-strip-types .tmp-deploy/holdings-layout-backup/preview.mjs`
Exit 0. Literal output: `Rendered actual components: sidebar selection, countdown 01:58:42 and summary deduplication PASS`.
The script extracts real TSX components, supplies explicit synthetic order/side snapshots and renders preview.html. It asserts selected order state, countdown and removal of duplicate header fields. External dependencies in this isolated preview are stubs; it is not a connected-wallet integration test.
Browser screenshots reviewed at 1366x900 and 390x844: desktop sidebar, mobile stacked selector, summary grid and timer labels visible without horizontal overflow. Temporary viewport reset and preview server stopped.

Commands: `node --experimental-strip-types frontend/src/utils/expiredMarketWindow.test.ts` (3 pass), `node --experimental-strip-types frontend/src/utils/underlyingPrice.test.ts` (2 pass). Both exit 0.
Command: `npm --prefix frontend run build`. Exit 0. Output `✓ 278 modules transformed.`, `✓ built in 4.45s`.

Command: `& ./.tmp-deploy/holdings-layout-backup/rollback.ps1 -VerifyOnly`. Exit 0. Output `Rollback source hashes verified`. Test restores isolated copy only.
Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-holdings-layout-20260915.tgz`. Exit 0.
Server backup: /opt/nst/app/frontend.backup-20260915-205528.
Online HTML asset: /nst/assets/index-BWAfNgX2.js. Verified strings: 持仓订单选择, 截止时间同步中, 追保倒计时.

No wallet signatures, on-chain margin calls or real-time connected-account replay performed. Production order selection uses existing React selection state; screenshot preview is static.
