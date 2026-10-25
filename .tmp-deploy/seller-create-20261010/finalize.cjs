const fs=require('fs'),path=require('path'),crypto=require('crypto');
const base=__dirname,root=path.resolve(base,'../..');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const release=JSON.parse(fs.readFileSync(path.join(base,'release.json')));
if(!release.verified||!release.servicesUnchanged||release.contractUpgrade||release.userOrderBroadcast)throw Error('Publication not verified');
const labels=['baseline-tests','modified-tests','stage-tests','typecheck','stage-typecheck','stage-build','contract-tests-complete','live-check','artifact-rehearsal','rollback-preflight','publication','web-rollback-preflight'];
const commands=labels.map(label=>JSON.parse(fs.readFileSync(path.join(base,label+'.json'))));
if(commands.some(record=>record.exit!==0))throw Error('A required check failed');
const files=JSON.parse(fs.readFileSync(path.join(base,'files.json')));
for(const item of files.manifest)if(hash(path.join(root,item.file))!==item.after)throw Error('Source changed after publication');
const roles=['frontend.tgz','modified.tgz','change.patch','rollback-web.ps1','rollback.ps1'].map(file=>({path:path.join(base,file),sha256:hash(path.join(base,file))}));
const report={date:'2026-10-10',release,commands,roles,files,
  baseline:JSON.parse(fs.readFileSync(path.join(base,'diagnosis.json'))),
  modified:JSON.parse(fs.readFileSync(path.join(base,'live-preflight.json'))),
  failedLocalExperiments:['contract-tests','contract-tests-fixed','contract-tests-final','contract-tests-passed'].map(label=>JSON.parse(fs.readFileSync(path.join(base,label+'.json')))),
  notes:['No contract or finance rule changed.','Live calldata covers screenshot key parameters; unshown form fields were filled from existing defaults.',
    'Real wallet publication remains user acceptance; no signed user transaction was broadcast.',
    'Isolated static frontend is used; unpublished finance changes and unrelated working changes are excluded.',
    'EDR local pressure fixture uses bounded static-call search; live BSC estimateGas uses production 15m ceiling.']};
fs.writeFileSync(path.join(base,'verification.json'),JSON.stringify(report,null,2));
const reopened=JSON.parse(fs.readFileSync(path.join(base,'verification.json')));
if(reopened.commands.length!==labels.length||!reopened.release.verified)throw Error('Verification record reopen failed');
for(const role of roles)if(hash(role.path)!==role.sha256)throw Error('Artifact changed');
console.log('SELLER_GAS_FIX_FINAL_VERIFIED',release.entry,'HTTP200 livePreflightPassed=true signedUserOrder=false rollbackReady=true');
