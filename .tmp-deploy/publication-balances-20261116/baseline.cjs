const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const original=path.join(__dirname,'original'),s=fs.readFileSync(path.join(original,'frontend/src/hooks/useContracts.ts'),'utf8'),callback=s.slice(s.indexOf('const checkPublicationFunding ='),s.indexOf('const getOptionsCoreAddress'));
assert.match(callback,/readPublicationFunding/);assert.doesNotMatch(callback,/readPublicationGas|nativeGas|assertPublicationNativeTransaction/);
for(const p of['CreateBuyerRFQ','CreateSellerOrder'])assert.doesNotMatch(fs.readFileSync(path.join(original,'frontend/src/pages/'+p+'.tsx'),'utf8'),/PublicationGasDetails/);
console.log(JSON.stringify({reproduced:true,USDTPrecheckPresent:true,nativeGasPrecheckAbsent:true,buyerAndSellerConfirmOmitNativeBudget:true,transactions:0}));
