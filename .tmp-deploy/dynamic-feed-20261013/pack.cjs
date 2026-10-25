const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const base=__dirname,root=path.resolve(base,'../..'),hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const baseline=JSON.parse(fs.readFileSync(path.join(base,'baseline.json'))),manifest=baseline.manifest;
const allowed=new Set(['pages/MyOrders.tsx','constants/orderStatus.ts','utils/dynamicFeedPayment.ts','components/DynamicFeedConfirmation.tsx','utils/initialFeedHistory.ts']);
function checkScope(a,b,rel=''){
 for(const name of new Set([...fs.readdirSync(a),...fs.readdirSync(b)])){
  const x=path.join(a,name),y=path.join(b,name),key=rel+name;
  if(fs.existsSync(x)&&fs.statSync(x).isDirectory()){if(!fs.existsSync(y))throw Error('Missing '+key);checkScope(x,y,key+'/');}
  else if((!fs.existsSync(x)||!fs.existsSync(y)||hash(x)!==hash(y))&&!allowed.has(key))throw Error('Unrelated stage drift '+key);
 }
}
checkScope(path.join(root,'.tmp-deploy/quote-template-20261010/stage/frontend/src'),path.join(base,'stage/frontend/src'));
let patch='';
for(const item of manifest){
 const old=path.join(base,'original',item.file),next=path.join(base,'modified',item.file);
 if(item.before!==null&&hash(old)!==item.before)throw Error('Original drift '+item.file);
 fs.mkdirSync(path.dirname(next),{recursive:true});fs.copyFileSync(path.join(root,item.file),next);item.after=hash(next);
 const diff=cp.spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--',item.before===null?'NUL':old,next],{encoding:'utf8'});
 if(![0,1].includes(diff.status))throw Error(diff.stderr);
 patch+=diff.stdout.split('\n').map(line=>line.startsWith('diff --git ')?`diff --git a/${item.file} b/${item.file}`:line.startsWith('--- ')?item.before===null?'--- /dev/null':`--- a/${item.file}`:line.startsWith('+++ ')?`+++ b/${item.file}`:line).join('\n');
}
fs.writeFileSync(path.join(base,'change.patch'),patch);
for(const [name,dir]of [['modified.tgz','modified'],['frontend.tgz','stage/frontend/dist']]){const r=cp.spawnSync('tar',['-czf',path.join(base,name),'-C',path.join(base,dir),'.'],{encoding:'utf8'});if(r.status!==0)throw Error(r.stderr);}
const entry=fs.readFileSync(path.join(base,'stage/frontend/dist/index.html'),'utf8').match(/src="([^"]+\.js)"/)?.[1];
const bundle=fs.readFileSync(path.join(base,'stage/frontend/dist/assets',path.basename(entry)),'utf8');
for(const marker of ['再次确认发起动态喂价','初始喂价（成交）','1/1 为测试档位'])if(!bundle.includes(marker))throw Error('Missing bundle marker '+marker);
if(bundle.includes('initialPriceRejectionPenaltyRateBp'))throw Error('Unpublished financial rule leaked');
fs.writeFileSync(path.join(base,'files.json'),JSON.stringify({manifest,entry,packageHash:hash(path.join(base,'frontend.tgz')),sourcePackageHash:hash(path.join(base,'modified.tgz')),stageScope:[...allowed],pendingFinanceChangesExcluded:true},null,2));
console.log('DYNAMIC_PACKAGE_VERIFIED '+entry+' files='+manifest.length+' stageScope=5 pendingFinanceChangesExcluded=true');
