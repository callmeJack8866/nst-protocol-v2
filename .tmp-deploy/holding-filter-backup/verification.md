# Holding filter fix — 2026-09-14

Source backup SHA256: C9A8D568FD9FB5B073A88C673508407E0249D6DFF0C3989D835C3AA5EB2B907F.
Changed branch: isExpiredMarketWindowOrder only accepts unmatched states 0/1. No contract or balance modification.

Baseline/modified verification: Node loaded isExpiredMarketWindowOrder bodies from backup and current MyOrders.tsx; supplied status=4, isOpenOrderExpired=false, isSellerQuoteExpired=true (old quote metadata). Literal output:
```
BASELINE_LIVE_CLASSIFIED_EXPIRED=true
MODIFIED_LIVE_CLASSIFIED_EXPIRED=false
```
Exit 0. Source-level verification, not a signed live transaction.

Command: `node --experimental-strip-types frontend/src/utils/expiredMarketWindow.test.ts`
Exit 0. `tests 3`, `pass 3`, `fail 0`.
Tests cover LIVE order #199 scenario, matched/initial-feed/holding/final-feed/settlement/arbitration/terminal states, and unchanged expiry of unmatched listings.

Command: `npm --prefix frontend run build`
Exit 0. `✓ 277 modules transformed.`, `✓ built in 5.18s`.

Command: `& ./.tmp-deploy/holding-filter-backup/rollback.ps1 -VerifyOnly`
Exit 0. `Rollback source hashes verified`. Isolated restore tested; live source retained.

Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-holding-filter-20260914.tgz`
Exit 0. Server backup: `/opt/nst/app/frontend.backup-20260914-145150`.
Online HTML and JS: `ASSET=/nst/assets/index-CPZ6KJIe.js`, `HTTP=200`.
Authenticated browser replay of #199 was not performed. If chain status changes, its display follows the current state.
