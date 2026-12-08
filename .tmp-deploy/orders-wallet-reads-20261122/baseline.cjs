const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const prior=JSON.parse(fs.readFileSync(path.join(__dirname,'../orders-wallet-diagnosis-20261122/diagnosis.json'),'utf8'));
const page=fs.readFileSync(path.join(__dirname,'original/frontend/src/pages/MyOrders.tsx'),'utf8');
assert.equal(prior.providerRequestTimeoutMs,300000);assert.equal(prior.sourceMatchesRelease,true);
for(const state of Object.values(prior.pageEffectFixtures)){assert.equal(state.loading,false);assert.equal(state.buyer.length+state.seller.length,0);assert.match(state.ready,/^97:/);}
assert.match(page,/orders\.length === 0 \? \(/);assert.doesNotMatch(page,/orderListIncomplete/);
console.log(JSON.stringify({baseline:'failed indexes and detail reads rendered no orders',transportTimeoutMs:prior.providerRequestTimeoutMs,wallet:'10F4',chainWrites:0}));
