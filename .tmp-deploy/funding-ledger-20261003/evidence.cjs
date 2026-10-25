const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..');
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const originals=path.join(__dirname,'original'),current=path.join(__dirname,'current');
const paths=['frontend/src/pages/MyOrders.tsx','frontend/src/utils/holdingPnl.ts','frontend/src/utils/holdingPnl.test.ts','frontend/src/components/HoldingFundingDetails.tsx','frontend/src/services/orderFunding.ts'];
const backendFiles=fs.readFileSync(path.join(__dirname,'backend-release/files.txt'),'utf8').trim().split(/\r?\n/).map(x=>'backend/'+x);
const records=[];let patch='';
for(const file of [...paths,...backendFiles]){
 const source=file.startsWith('backend/')?path.join(__dirname,'backend-release',file.slice(8)):path.join(root,file);
 const old=path.join(originals,file),now=path.join(current,file);
 fs.mkdirSync(path.dirname(now),{recursive:true});fs.copyFileSync(source,now);
 const exists=fs.existsSync(old);records.push({path:file,before:exists?sha(old):null,after:sha(now)});
 const result=cp.spawnSync('git',['-c','core.autocrlf=false','diff','--no-index','--no-ext-diff',exists?old:'NUL',now],{encoding:'utf8',maxBuffer:8e6});
 if(result.status!==0&&result.status!==1)throw Error('Patch generation failed');
 const diff=result.stdout.split('\n').map(line=>line.startsWith('diff --git ')?`diff --git a/${file} b/${file}`
   :line.startsWith('--- ')?(exists?`--- a/${file}`:'--- /dev/null')
   :line.startsWith('+++ ')?`+++ b/${file}`:line).join('\n');patch+=diff;
}
fs.writeFileSync(path.join(__dirname,'files.json'),JSON.stringify(records,null,2));
fs.writeFileSync(path.join(__dirname,'change.patch'),patch);
const commands=[
 ['baseline',process.execPath,['-e',`const fs=require('fs');const p=fs.readFileSync('.tmp-deploy/funding-ledger-20261003/original/frontend/src/pages/MyOrders.tsx','utf8');if(!p.includes('recordsComplete: false')||!p.includes('const allFeeEvents: any[] = []'))process.exit(1);console.log('BASELINE_CONFIRMED: identity model present; fee reader is empty arrays; recordsComplete=false; actual funding history not connected.');`]],
 ['parser-service-tests',process.execPath,['--test','.tmp-deploy/funding-ledger-20261003/parser.test.cjs','.tmp-deploy/funding-ledger-20261003/service.test.cjs']],
 ['funding-margin-tests',process.execPath,['--experimental-strip-types','--test','frontend/src/utils/holdingPnl.test.ts','frontend/src/utils/marginActions.test.ts','frontend/src/utils/marginCountdown.test.ts']],
 ['component-render',process.execPath,['--experimental-strip-types','.tmp-deploy/funding-ledger-20261003/render-check.mjs']],
 ['controller-scope',process.execPath,['.tmp-deploy/funding-ledger-20261003/compile.cjs']],
];
const verification=[];
for(const [name,exe,args]of commands){const out=cp.spawnSync(exe,args,{cwd:root,encoding:'utf8',maxBuffer:8e6});
 fs.writeFileSync(path.join(__dirname,name+'.log'),(out.stdout||'')+(out.stderr||''));
 verification.push({name,command:[exe,...args],exitCode:out.status,stdout:out.stdout,stderr:out.stderr});
 console.log(`${name}: exit=${out.status}`);if(out.status!==0)throw Error(name+' failed');}
fs.writeFileSync(path.join(__dirname,'commands.json'),JSON.stringify(verification,null,2));
const rehearsal=path.join(__dirname,'patch-rehearsal');fs.mkdirSync(rehearsal,{recursive:true});
for(const record of records){if(record.before){const file=path.join(rehearsal,record.path);fs.mkdirSync(path.dirname(file),{recursive:true});fs.copyFileSync(path.join(originals,record.path),file);}}
const apply=cp.spawnSync('git',['-c','core.autocrlf=false','apply','--unsafe-paths','--directory='+path.relative(root,rehearsal).replaceAll('\\','/'),path.join(__dirname,'change.patch')],{cwd:root,encoding:'utf8'});
if(apply.status!==0)throw Error('Patch rehearsal failed: '+apply.stderr);
for(const record of records)if(sha(path.join(rehearsal,record.path))!==record.after)throw Error('Patched hash mismatch: '+record.path);
console.log(`PATCH_REPLAY_OK: ${records.length} file hashes match modified artifact`);
const tar=cp.spawnSync('tar',['-czf',path.join(__dirname,'modified.tgz'),'-C',current,'.'],{cwd:root,encoding:'utf8'});
if(tar.status!==0)throw Error('Artifact packaging failed');
console.log('MODIFIED_ARTIFACT_OK: SHA256='+sha(path.join(__dirname,'modified.tgz')));
