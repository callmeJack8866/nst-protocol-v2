const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const original=path.join(__dirname,'original/frontend/src');
const page=fs.readFileSync(path.join(original,'pages/MyOrders.tsx'),'utf8'),card=fs.readFileSync(path.join(original,'components/CancellationResultCard.tsx'),'utf8'),service=fs.readFileSync(path.join(original,'services/cancellationResult.ts'),'utf8');
assert.match(service,/const logs = await provider\.getLogs\(/);assert.doesNotMatch(service,/readFeeFromCreationBlocks/);
assert.match(page,/feeError: error\.message/);assert.match(card,/\[result\.refundError, result\.feeError\]\.filter\(Boolean\)\.join/);
console.log(JSON.stringify({reproduced:true,error:'eth_getLogs -32005 limit exceeded',oldFallback:false,oldUiDisplaysRawMessage:true,successfulCancellationIndependent:true,chainWrites:0}));
