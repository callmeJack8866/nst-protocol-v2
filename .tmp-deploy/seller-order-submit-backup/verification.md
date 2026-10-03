# Seller order submission, 2026-09-25

## Changed behavior
Path: CreateSellerOrder -> useContracts.createSellerOrder -> OptionsCore.createSellerOrder. The seller branch now performs a static contract call after funding/allowance checks, then sends with a 5,000,000 gas limit and waits for the receipt. Contract reverts stop before send; RPC gas estimation is skipped for the actual transaction. Buyer flow and contract code were not changed.

## Original and rollback
Original `frontend/src/hooks/useContracts.ts` was copied to this directory as `useContracts.ts` before editing. SHA256: `D38EB12A9A7E2358D9095F570631CA0A5E58A6700AB855D2E2CE4D7F25EAA60D`.
Baseline inspection command: `Get-Content .tmp-deploy/seller-order-submit-backup/useContracts.ts | Select-Object -Skip 690 -First 27` (exit 0). Literal relevant lines:
```
await ensureReusableTokenAllowance(activeUsdt, account as string, vaultAddr, totalRequired);
const tx = await activeOptionsCore.createSellerOrder(
    ...buildCreateSellerOrderArgs(params, getContractAddresses(TARGET_CHAIN_ID).USDT)
);
return await tx.wait();
```
No baseline browser transaction was sent. The baseline method relies on wallet/provider gas estimation.
Rollback verification command: `& ./.tmp-deploy/seller-order-submit-backup/rollback.ps1 -VerifyOnly` (exit 0). Literal output:
```
VERIFIED F:\Unstandardized_Products\NST\.tmp-deploy\seller-order-submit-backup\verified-useContracts.ts
```
The script without `-VerifyOnly` restores the hook. Rebuild and deploy afterward to roll back the online bundle. The unused new helper and test files can remain.

## Modified verification
Command: `node --experimental-strip-types frontend/src/utils/sellerOrderTransaction.test.ts` (exit 0). Inputs: mock contract method, `['ETH', 50n]`, gas limit `5000000n`, preflight revert. Literal summary:
```
ℹ tests 2
ℹ pass 2
ℹ fail 0
```
Behavior: success calls `preflight -> send -> wait`; preflight revert gives zero sends.
Command: `node --experimental-strip-types frontend/src/utils/sellerOrderPresentation.test.ts` (exit 0). Literal summary: `ℹ tests 10`, `ℹ pass 10`, `ℹ fail 0`. Confirms fee display and ABI argument ordering with existing fixtures.
Command: `npm --prefix frontend run build` (exit 0). Literal output: `✓ 280 modules transformed.`, `dist/assets/index-ZnTLdfrP.js 1,175.47 kB`, `✓ built in 3.49s`. Existing caniuse age and chunk size warnings only.
Command: `git diff --check` (exit 0, CRLF warnings only).
Command: `git apply --numstat .tmp-deploy/seller-order-submit-backup/change.patch` (exit 0). Literal output:
```
6 6 frontend/src/hooks/useContracts.ts
14 0 frontend/src/utils/sellerOrderTransaction.ts
32 0 frontend/src/utils/sellerOrderTransaction.test.ts
```

## Release
Command: `tar -czf .tmp-deploy/frontend-seller-order-submit-20260925.tgz -C frontend/dist .` (exit 0); `tar -tzf` (exit 0) listed `index.html`, `index-ZnTLdfrP.js`, `index-SysPvqXV.css`, `vite.svg`.
Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-seller-order-submit-20260925.tgz` (exit 0). Literal output: `BACKUP=/opt/nst/app/frontend.backup-20260925-132602`; nginx config test successful; new bundle listed.
Fresh PowerShell `Invoke-WebRequest` for `/nst/?sellerSubmit=20260925` and `/nst/assets/index-ZnTLdfrP.js` (exit 0): `HTML 200`, `BUNDLE /nst/assets/index-ZnTLdfrP.js 200`. Hashing the online response stream and local bundle (exit 0) returned identical SHA256 `EC3FFB03B512E01B298407CF775CE5E2BD94087AA06786CE83362C37D03C1315`.

## Remaining live check
No seller-wallet signature or real order creation was performed. A live seller attempt is still needed to distinguish an RPC estimation failure from a genuine contract revert (for example an existing active seller order). The new preflight should surface known revert selectors without sending the business transaction.
