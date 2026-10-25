const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const base=__dirname,root=path.resolve(base,'../..'),remote=path.join(root,'.tmp-deploy/funding-ledger-20261003/remote.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function run(label,args) {
  const result=cp.spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',maxBuffer:5*1024*1024});
  fs.writeFileSync(path.join(base,label+'.json'),JSON.stringify({command:process.execPath,args,stdout:result.stdout,stderr:result.stderr,exit:result.status},null,2));
  if(result.status!==0)throw Error(label+' failed; inspect saved record before retry');
  return result.stdout;
}
const stateCommand='pm2 jlist | node -e \'const fs=require("fs"); const names=["feedengine-backend","nst-initial-feed-keeper","nst-margin-keeper"]; console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8")).filter(x=>names.includes(x.name)).map(x=>({name:x.name,pid:x.pid,restarts:x.pm2_env.restart_time,status:x.pm2_env.status}))))\'';
async function main() {
  if(fs.existsSync(path.join(base,'release.json')))throw Error('Release record exists; do not deploy twice');
  const files=JSON.parse(fs.readFileSync(path.join(base,'files.json')));
  if(hash(fs.readFileSync(path.join(base,'frontend.tgz')))!==files.packageHash)throw Error('Package changed');
  for(const item of files.manifest)if(hash(fs.readFileSync(path.join(root,item.file)))!==item.after)throw Error('Source drift');
  for(const label of ['modified-tests','stage-tests','typecheck','stage-typecheck','contract-tests-complete','live-check','stage-build']) {
    if(JSON.parse(fs.readFileSync(path.join(base,label+'.json'))).exit!==0)throw Error('Validation not passed: '+label);
  }
  const before=JSON.parse(run('services-before',[remote,stateCommand]).trim());
  const baseline=run('remote-baseline',[remote,'sha256sum /opt/nst/app/frontend/assets/index-BziHX4HL.js']);
  if(!baseline.includes('beefc0e6f02750d4ecf2b147d49a831be9717ec137ab7ae8019d972fa7434d10'))throw Error('Live baseline changed');
  const output=run('upload',[path.join(root,'.tmp-deploy/upload-frontend-from-server-doc.js'),path.join(base,'frontend.tgz')]);
  const backup=output.match(/BACKUP=(\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6})/)?.[1];
  if(!backup)throw Error('Backup not recorded');
  fs.writeFileSync(path.join(base,'release.json'),JSON.stringify({backup,verified:false},null,2));
  const page=await fetch('http://165.154.40.91/nst/?verify=gas-20261010',{signal:AbortSignal.timeout(15000)});
  if(!page.ok)throw Error('Site HTTP '+page.status);
  const entry=(await page.text()).match(/src="([^"]+\.js)"/)?.[1];
  if(entry!==files.entry)throw Error('Unexpected served entry');
  const assets=[];
  for(const name of fs.readdirSync(path.join(base,'stage/frontend/dist/assets'))) {
    const response=await fetch('http://165.154.40.91/nst/assets/'+name,{signal:AbortSignal.timeout(15000)});
    const served=Buffer.from(await response.arrayBuffer());
    if(!response.ok||!served.equals(fs.readFileSync(path.join(base,'stage/frontend/dist/assets',name))))throw Error('Asset mismatch: '+name);
    assets.push({name,status:response.status,sha256:hash(served)});
  }
  const after=JSON.parse(run('services-after',[remote,stateCommand]).trim());
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Backend or keeper process state changed');
  const record={backup,verified:true,entry,assets,pageStatus:page.status,servicesUnchanged:true,services:after,contractUpgrade:false,userOrderBroadcast:false};
  fs.writeFileSync(path.join(base,'release.json'),JSON.stringify(record,null,2));
  console.log('SELLER_GAS_WEB_PUBLISHED_AND_VERIFIED',entry,'assets='+assets.length,'servicesUnchanged=true contractUpgrade=false userOrderBroadcast=false');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
