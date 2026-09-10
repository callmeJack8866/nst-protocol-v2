# Accept quote UX verification — 2026-09-10

## Baseline and modified source check
Command (PowerShell, repo root):
```powershell
$before=Get-Content .tmp-deploy/accept-quote-ux-backup/MyOrders.tsx -Raw
$after=Get-Content frontend/src/pages/MyOrders.tsx -Raw
Write-Output "BASELINE_PROGRESS=$($before.Contains('acceptProgress'))"
Write-Output "MODIFIED_PROGRESS=$($after.Contains('acceptProgress'))"
```
Literal output: `BASELINE_PROGRESS=False`, `MODIFIED_PROGRESS=True`. Exit 0.
This checks source changes, not baseline browser behavior.

## Regression tests
Command: `node --experimental-strip-types frontend/src/utils/quoteTransaction.test.ts`
Exit 0. Output summary: `tests 3`, `pass 3`, `fail 0`.
Inputs cover late read after 5ms timeout, double click on same operation key, successful and failed reads.
Verified: late read does not continue to send; double click is blocked; release permits retry.

## Build
Command: `npm --prefix frontend run build`
Exit 0. Output: `✓ 274 modules transformed.` and `✓ built in 2.88s`.
Asset: `dist/assets/index-D5Tlm4mN.js`.

## Rollback
Command: `& ./.tmp-deploy/accept-quote-ux-backup/rollback.ps1 -VerifyOnly`
Exit 0. Literal output: `Rollback source hashes verified`.
Restores snapshots to isolated verification paths; live source is not reverted.

## Deployment
Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-accept-quote-ux-20260910.tgz`
Exit 0. Server backup: `/opt/nst/app/frontend.backup-20260910-001904`.
HTTP check: `http://165.154.40.91/nst/` references `/nst/assets/index-D5Tlm4mN.js`.
Literal checks: `重新校验并重试=True`, `正在准备交易：校验接受报价并估算 Gas=True`, `当前请求仍有效=True`.

## Limits
No signed wallet transaction or live reproduction of order 196 was performed.
Already dispatched wallet requests are not cancelled by JavaScript timeout; the UI retains the lock instead.
Operation lock is scoped to this browser tab, not an on-chain business ID or cross-tab lock.
Ambiguous submitted outcomes remain locked for manual wallet/chain reconciliation; no automatic resend.
