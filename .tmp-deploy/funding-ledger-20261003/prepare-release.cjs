const fs=require('fs'),path=require('path'),cp=require('child_process');
const root=path.resolve(__dirname,'../..'),stage=path.join(__dirname,'stage');
fs.mkdirSync(stage,{recursive:true});
for(const folder of ['frontend','shared'])fs.cpSync(path.join(root,folder),path.join(stage,folder),{
 recursive:true,filter:p=>!p.split(path.sep).some(x=>['node_modules','dist','.git'].includes(x))});
const pretimeout=path.join(root,'.tmp-deploy/initial-feed-timeout-20261003/original/frontend/src/pages/MyOrders.tsx');
const base=path.join(__dirname,'original/frontend/src/pages/MyOrders.tsx');
const current=path.join(root,'frontend/src/pages/MyOrders.tsx');
const merged=cp.spawnSync('git',['merge-file','-p',pretimeout,base,current],{encoding:'utf8',maxBuffer:8e6});
if(merged.status!==0){
 fs.writeFileSync(path.join(stage,'frontend/src/pages/MyOrders.tsx'),merged.stdout);
 throw Error('Funding-only release merge needs explicit conflict resolution in stage/frontend/src/pages/MyOrders.tsx');
}
if(merged.stdout.includes('OrderCancellationDetails')||merged.stdout.includes('isInitialFeedTimeoutEligible'))throw Error('Pending timeout code leaked into funding release');
// Mechanical three-way merge in an isolated release copy; workspace stays intact.
fs.writeFileSync(path.join(stage,'frontend/src/pages/MyOrders.tsx'),merged.stdout);
fs.copyFileSync(path.join(root,'.tmp-deploy/initial-feed-timeout-20261003/original/frontend/src/contracts/abis.ts'),path.join(stage,'frontend/src/contracts/abis.ts'));
const link=path.join(stage,'frontend/node_modules');if(!fs.existsSync(link))fs.symlinkSync(path.join(root,'frontend/node_modules'),link,'junction');
console.log('FUNDING_ONLY_STAGE_OK: funding ledger included; pending timeout UI/ABI excluded; workspace preserved');
