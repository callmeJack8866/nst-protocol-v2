# Price currency verification

Baseline: MyOrders formatFeedPrice called formatMoney, which prepended `$`. Baseline snapshot: MyOrders.tsx in this directory. SHA256 FD02B6F747E69D8BABA1DFBB8F2C85379E39097F49668272490F2F5E695E6A64.
Modified: shared underlying price formatter; Feed currency propagated to all child summaries in displayed orders. A-share market/category fallback is CNY; unknown is --, not USD. Summary PnL uses settlement currency.

Command: `node --experimental-strip-types frontend/src/utils/underlyingPrice.test.ts`
Exit 0; literal summary: `tests 2`, `pass 2`, `fail 0`.
Inputs: price 12.88 with A-share metadata before/after CNY Feed; explicit HKD; unknown market; 0.0001 and zero.
Expected and verified: `12.88 CNY`, `12.88 CNY`, `HKD`, `--`, `0.0001 CNY`, empty zero price.

Command: `npm --prefix frontend run build`
Exit 0. Output: `✓ 276 modules transformed.`, `✓ built in 2.76s`.

Command: `& ./.tmp-deploy/price-currency-backup/rollback.ps1 -VerifyOnly`
Exit 0. Output: `Rollback source hashes verified`. Verification restored an isolated copy, not live source.

Command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-price-currency-20260910.tgz`
Exit 0. Server backup: `/opt/nst/app/frontend.backup-20260910-003513`.
Online HTML: `ASSET=/nst/assets/index-BktxYSwE.js`; resource `HTTP=200`.

No wallet signing, price conversion, or on-chain order changes. Authenticated browser replay of #186 was not performed. Other monetary UI outside these summaries was not comprehensively audited.
