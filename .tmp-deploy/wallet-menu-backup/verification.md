# Wallet menu release — 2026-09-16

## Scope
Connected address now opens a menu. Disconnect records manual intent; reconnect/focus/account events respect it. Explicit account selection requests wallet permissions and stale connection attempts are discarded. No contract, RPC, token approval or transaction changes in this patch.

## Baseline
Original files preserved as Header.tsx and WalletContext.tsx in this directory. SHA256 hashes are pinned and checked by rollback.ps1.
Command: `git diff --no-index -- .tmp-deploy/wallet-menu-backup/Header.tsx frontend/src/components/Header.tsx`
Exit: 1 (expected differences). Baseline address button had no click handler. This is source inspection, not a baseline browser execution.
Command: `git diff --no-index -- .tmp-deploy/wallet-menu-backup/WalletContext.tsx frontend/src/context/WalletContext.tsx`
Exit: 1 (expected differences). Baseline disconnect reset state without a manual-disconnect guard.

## Modified checks
Command: `node --experimental-strip-types frontend/src/context/walletConnectionIntent.test.ts`
Exit: 0. Literal summary:
```
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
```
Inputs: in-memory storage; mock wallet permission RPC; error codes 4200 and 4001.
Command: `npm --prefix frontend run build`
Exit: 0. Output:
```
✓ 279 modules transformed.
dist/assets/index-SysPvqXV.css     89.35 kB
dist/assets/index-BuVhrm-Q.js   1,175.34 kB
✓ built in 4.35s
```
Existing bundle-size and browserslist-age warnings remain.
Command: `git diff --check`
Exit: 0 (line-ending warnings only).
Command: `git apply --numstat .tmp-deploy/wallet-menu-backup/change.patch`
Exit: 0. Output:
```
44 3 frontend/src/components/Header.tsx
37 4 frontend/src/context/WalletContext.tsx
17 0 frontend/src/context/walletConnectionIntent.ts
23 0 frontend/src/context/walletConnectionIntent.test.ts
```

## Browser checks from preceding execution
Real Header and WalletProvider, mock injected wallet only: connected account 0x1111111111111111111111111111111111111111; address click exposed menu; disconnect displayed 已断开; focus and reload stayed disconnected; explicit reconnect displayed 已连接 0x2222222222222222222222222222222222222222. No real wallet signatures or transactions. The prior preview process was already gone at continuation.

## Rollback validation
Command: `& ./.tmp-deploy/wallet-menu-backup/rollback.ps1 -VerifyOnly`
Exit: 0. Literal output:
```
VERIFIED Header.tsx
VERIFIED WalletContext.tsx
```
Copies originals into isolated files and verifies hashes; does not revert current changes. Without -VerifyOnly restores source files; rebuild/redeploy required to revert served app. New unused helper/test files remain.

## Package and deployment
Command: `tar -czf .tmp-deploy/frontend-wallet-menu-20260916.tgz -C frontend/dist .`
Exit: 0. Archive listing verified with `tar -tzf` (exit 0).
Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-wallet-menu-20260916.tgz`
Exit: 0. Output:
```
BACKUP=/opt/nst/app/frontend.backup-20260916-101426
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
```
Fresh HTTP fetch of http://165.154.40.91/nst/?walletMenu=20260916 and its script compared online bytes against local dist and checked menu strings. Exit 0:
```
HTML HTTP 200
ASSET /nst/assets/index-BuVhrm-Q.js HTTP 200
ONLINE_BUNDLE_MATCH true
SHA256 a73123010dfd591cdb3438c5e3038dac551d3041bfc19cad1faa2d0e19bdaf96
```
Real MetaMask interaction remains user-side acceptance. Account switching uses the existing selected injected provider; this is not a multi-wallet-app selector. Disconnect is site-local, not approval revocation.
