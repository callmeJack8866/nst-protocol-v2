const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),base=__dirname,root=path.resolve(base,'../..');
const remote=path.join(root,'.tmp-deploy/funding-ledger-20261003/remote.cjs'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function run(label,args){const r=cp.spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',maxBuffer:8e6});fs.writeFileSync(path.join(base,label+'.json'),JSON.stringify({command:process.execPath,args,cwd:root,stdout:r.stdout,stderr:r.stderr,exit:r.status},null,2));if(r.status!==0)throw Error(label+' failed');return r.stdout;}
const stateCommand='pm2 jlist | node -e \'const fs=require("fs");const names=["feedengine-backend","nst-initial-feed-keeper","nst-margin-keeper"];console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8")).filter(x=>names.includes(x.name)).map(x=>({name:x.name,pid:x.pid,restarts:x.pm2_env.restart_time,status:x.pm2_env.status}))))\'';
async function main(){
 if(fs.existsSync(path.join(base,'release.json')))throw Error('Release exists; inspect before retry');
 const files=JSON.parse(fs.readFileSync(path.join(base,'files.json'))),baseline=JSON.parse(fs.readFileSync(path.join(base,'baseline.json')));
 if(hash(fs.readFileSync(path.join(base,'frontend.tgz')))!==files.packageHash)throw Error('Package drift');
 for(const item of files.manifest)if(hash(fs.readFileSync(path.join(root,item.file)))!==item.after)throw Error('Source drift');
 for(const label of ['frontend-tests','stage-tests-final-corrected','regressions','root-typecheck-final','stage-typecheck','stage-build','contract-tests','mainnet-guard-final','pack','rehearsal','chain-audit-command'])if(JSON.parse(fs.readFileSync(path.join(base,label+'.json'))).exit!==0)throw Error('Validation failed '+label);
 for(const label of ['chain-audit','backend-release'])if(!JSON.parse(fs.readFileSync(path.join(base,label+'.json'))).verified)throw Error('Unverified '+label);
 const before=JSON.parse(run('services-before-web',[remote,stateCommand]).trim());if(before.some(x=>x.status!=='online'))throw Error('Service not online');
 const old=run('remote-web-baseline',[remote,'sha256sum /opt/nst/app/frontend/assets/'+path.basename(baseline.website.entry)]);if(!old.includes(baseline.website.sha256))throw Error('Live baseline drift');
 const health=run('backend-health',[remote,'curl -fsS --max-time 15 http://127.0.0.1:3001/health']);if(JSON.parse(health).status!=='ok')throw Error('Backend health failed');
 const output=run('upload',[path.join(root,'.tmp-deploy/upload-frontend-from-server-doc.js'),path.join(base,'frontend.tgz')]);
 const backup=output.match(/BACKUP=(\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6})/)?.[1];if(!backup)throw Error('No web backup');
 fs.writeFileSync(path.join(base,'release.json'),JSON.stringify({backup,verified:false},null,2));
 const page=await fetch('http://165.154.40.91/nst/orders?verify=dynamic-20261013',{signal:AbortSignal.timeout(15000)});if(!page.ok)throw Error('Page HTTP '+page.status);
 const entry=(await page.text()).match(/src="([^"]+\.js)"/)?.[1];if(entry!==files.entry)throw Error('Entry mismatch');
 const assets=[];for(const name of fs.readdirSync(path.join(base,'stage/frontend/dist/assets'))){const response=await fetch('http://165.154.40.91/nst/assets/'+name,{signal:AbortSignal.timeout(15000)}),served=Buffer.from(await response.arrayBuffer());if(!response.ok||!served.equals(fs.readFileSync(path.join(base,'stage/frontend/dist/assets',name))))throw Error('Asset mismatch '+name);assets.push({name,status:response.status,sha256:hash(served)});}
 const after=JSON.parse(run('services-after-web',[remote,stateCommand]).trim());if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Service/keeper changed during web release');
 fs.writeFileSync(path.join(base,'release.json'),JSON.stringify({backup,verified:true,entry,assets,pageStatus:page.status,servicesUnchanged:true,services:after,contractAudit:'chain-audit.json',backendRelease:'backend-release.json',userOrderBroadcast:false},null,2));
 console.log('DYNAMIC_WEB_PUBLISHED_VERIFIED '+entry+' assets='+assets.length+' servicesUnchanged=true userOrderBroadcast=false');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
