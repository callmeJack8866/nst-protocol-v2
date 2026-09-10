# Republish designated seller fix

Read-only chain result for order 197 (BSC testnet, OptionsCore 0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB):
```
buyer=0x556330070784C7c963d0c8B1889e072f7980B036
sellerType=2
designatedSeller=0x27ACB338cdA60B3C164365239b2eBc01001340D8
status=0
createdAt=1788555921
expiryTimestamp=1795046400
```
This explains exclusion of a viewer ending 10F4 by the existing designated-seller filter; no order or permission was changed on-chain.

Baseline command: `Select-String -Path .tmp-deploy/republish-seller-backup/CreateBuyerRFQ.tsx -Pattern 'designatedSeller: source.designatedSeller'`.
Baseline literal code: `designatedSeller: source.designatedSeller || '',`.
Modified command: `node --experimental-strip-types frontend/src/utils/republishSeller.test.ts`.
Exit 0: `tests 2`, `pass 2`, `fail 0`.
Inputs: historical seller type 2/address ending 340D8; seller types 0 and 1.
Verified output: designated scope preserved and address empty; open/seat scope preserved. Original source object unchanged.

Build command: `npm --prefix frontend run build`. Exit 0.
Literal output: `✓ 275 modules transformed.`, `✓ built in 3.03s`.

Deployment command: `node .tmp-deploy/upload-frontend-from-server-doc.js .tmp-deploy/frontend-republish-seller-20260910.tgz`. Exit 0.
Server backup: `/opt/nst/app/frontend.backup-20260910-002916`.
HTTP resource verified: `ASSET=/nst/assets/index-DEQZvvLI.js`, `REPUBLISH_NOTICE=True`.

Rollback command: `& ./.tmp-deploy/republish-seller-backup/rollback.ps1 -VerifyOnly`. Exit 0.
Literal output: `Rollback source hashes verified`.
Test mode restored copies only, leaving the patched source live.

No new order was published and no wallet signature was executed during verification.
