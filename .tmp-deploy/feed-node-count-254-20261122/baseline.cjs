const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const page=fs.readFileSync(path.join(__dirname,'original/frontend/src/pages/MyOrders.tsx'),'utf8'),sample=JSON.parse(fs.readFileSync(path.join(__dirname,'live-read.json'),'utf8')),r=sample.records.find(x=>x.id===1861);
assert.equal(r.finalized,true);assert.equal(r.submittedCount,0);assert.equal(r.totalFeeders,1);assert.equal(sample.initialValidReveals,1);
assert.ok(/record\.submittedCount\s*\/\s*record\.totalFeeders/.test(page));assert.ok(/\$\{record\.submittedCount\}\/\$\{record\.totalFeeders\}/.test(page));
console.log(JSON.stringify({order:254,request:1861,status:'已回传',oldNodes:'0/1',actualFeedEngineValidReveals:1,chainWrites:0}));
