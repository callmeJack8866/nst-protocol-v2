const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const root=path.resolve(__dirname,'../..'),base=__dirname;
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const baseline=JSON.parse(fs.readFileSync(path.join(base,'baseline.json'))),manifest=baseline.manifest;
const allowed=new Set(['pages/MyOrders.tsx','components/QuoteConditionRow.tsx','components/quoteConditions.css','components/QuoteOrderHeading.tsx']);
function checkDirectory(previous,current,relative=''){
 for(const name of fs.readdirSync(previous)){
  const a=path.join(previous,name),b=path.join(current,name),rel=relative+name;
  if(fs.statSync(a).isDirectory())checkDirectory(a,b,rel+'/');
  else if(!fs.existsSync(b)||(hash(a)!==hash(b)&&!allowed.has(rel)))throw Error('Unrelated stage drift: '+rel);
 }
 for(const name of fs.readdirSync(current))if(!fs.existsSync(path.join(previous,name))&&!allowed.has(relative+name))throw Error('Unexpected new stage file: '+relative+name);
}
checkDirectory(path.join(root,'.tmp-deploy/seller-create-20261010/stage/frontend/src'),path.join(base,'stage/frontend/src'));
let patch='';
for(const item of manifest){
 const original=path.join(base,'original',item.file),modified=path.join(base,'modified',item.file);
 if(item.before!==null&&hash(original)!==item.before)throw Error('Original hash drift');
 fs.mkdirSync(path.dirname(modified),{recursive:true});fs.copyFileSync(path.join(root,item.file),modified);item.after=hash(modified);
 const result=cp.spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-prefix','--',item.before===null?'NUL':original,modified],{encoding:'utf8'});
 if(![0,1].includes(result.status))throw Error(result.stderr);
 patch+=result.stdout.split('\n').map(line=>line.startsWith('diff --git ')?`diff --git a/${item.file} b/${item.file}`:line.startsWith('--- ')?item.before===null?'--- /dev/null':`--- a/${item.file}`:line.startsWith('+++ ')?`+++ b/${item.file}`:line).join('\n');
}
fs.writeFileSync(path.join(base,'change.patch'),patch);
for(const [archive,directory]of [['modified.tgz',path.join(base,'modified')],['frontend.tgz',path.join(base,'stage/frontend/dist')]]){
 const result=cp.spawnSync('tar',['-czf',path.join(base,archive),'-C',directory,'.'],{encoding:'utf8'});if(result.status!==0)throw Error(result.stderr);
}
const html=fs.readFileSync(path.join(base,'stage/frontend/dist/index.html'),'utf8'),entry=html.match(/src="([^"]+\.js)"/)?.[1];
const bytes=fs.readFileSync(path.join(base,'stage/frontend/dist/assets',path.basename(entry)),'utf8');
if(!bytes.includes('quote-template-heading')||!bytes.includes('我方报价（卖方）')||!bytes.includes('拒绝该价格成交')||bytes.includes('initialPriceRejectionPenaltyRateBp'))throw Error('Release marker mismatch or pending fee rules leaked');
if(!fs.readFileSync(path.join(root,'design-qa.md'),'utf8').includes('Final result: passed'))throw Error('Visual gate not passed');
fs.writeFileSync(path.join(base,'files.json'),JSON.stringify({manifest,entry,packageHash:hash(path.join(base,'frontend.tgz')),sourcePackageHash:hash(path.join(base,'modified.tgz'))},null,2));
console.log('TEMPLATE_PACKAGE_VERIFIED',entry,'manifest='+manifest.length,'stageScope=4-source-files pendingFinanceChangesExcluded=true');
