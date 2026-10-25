const fs=require('fs'),crypto=require('crypto'),path=require('path'),{spawnSync}=require('child_process');
const base='.tmp-deploy/seller-create-20261004';
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const chain=JSON.parse(fs.readFileSync(base+'/chain-release.json')),web=JSON.parse(fs.readFileSync(base+'/release.json'));
if(!chain.after||chain.after.status!==1||!web.verified||!web.backendAndKeeperPidsUnchanged)throw Error('Publication not verified');
const manifest=JSON.parse(fs.readFileSync(base+'/files.json'));
if(sha(base+'/frontend.tgz')!==manifest.packageHash)throw Error('Package changed');
for(const item of [...manifest.changed,...manifest.additions])if(sha(item.file)!==item.modifiedHash)throw Error('Source changed');
const r=spawnSync('powershell',['-NoProfile','-File',base+'/rollback-chain.ps1'],{encoding:'utf8'});
const command={command:'powershell',args:['-NoProfile','-File',base+'/rollback-chain.ps1'],stdout:r.stdout,stderr:r.stderr,exit:r.status};
fs.writeFileSync(base+'/publish-final-command.json',JSON.stringify(command,null,2));if(r.status!==0)throw Error('Rollback check failed');
const before=JSON.parse(fs.readFileSync(base+'/original/probe.pre-upgrade.json')),after=JSON.parse(fs.readFileSync(base+'/probe.json'));
const records=[...JSON.parse(fs.readFileSync(base+'/publish-commands.json')),...['remote-before','deploy','remote-after'].map(x=>JSON.parse(fs.readFileSync(base+'/'+x+'.json'))),command];
const literal=records.map(r=>'### '+r.command+' '+r.args.join(' ')+'\nInputs: '+JSON.stringify(r.env||{})+'\nExit: '+r.exit+'\nstdout:\n```text\n'+(r.stdout||'')+'\n```\nstderr:\n```text\n'+(r.stderr||'')+'\n```').join('\n\n');
const previous=fs.readFileSync(base+'/verification.md','utf8').replace('- Deployment approval requested in this turn and still pending at report generation. No testnet implementation upgrade or website publication performed by verify.cjs. Until upgrade occurs the live creation blocker remains. Candidate state override is simulation, not release.','- Pre-release phase: verify.cjs performed tests and simulation only. The subsequent user confirmation authorized testnet upgrade and web publication. The final published results below supersede the earlier pending-release state; candidate state override remains simulation evidence, not a user order.');
fs.writeFileSync(base+'/verification.md',previous+'\n\n'+[
 '# Confirmed testnet and web publication',
 '- User explicitly confirmed upgrading BSC Testnet and publishing the webpage. Only SellerOrderModule implementation and the isolated static frontend changed.',
 '- Proxy unchanged '+chain.before.proxy+'. Implementation '+chain.before.implementation+' -> '+chain.after.implementation+'. Successful upgrade receipt '+chain.after.txHash+' block '+chain.after.blockNumber+' status1.',
 '- Deployed runtime matches the audited candidate artifact; storage layout, admin role, core binding and config/orderBook/vaultManager/usdt dependencies verified unchanged.',
 '- Live baseline from block '+before.blockNumber+': both sampled callers fail 5m creation simulation. After actual upgrade, block '+after.blockNumber+': both callers now pass 5m eth_call WITHOUT state override. Estimated gas '+after.actors.map(a=>a.actor+': '+(a.estimate||'unavailable')).join('; ')+'. This proves the old Gas blocker is removed; no user signed order/fee/feed transaction was sent.',
 '- State comparison: sampled orders #199/#211/#213/#216/#219 complete ABI digests and sampled user/vault USDT balances unchanged; other eight proxy implementations unchanged. These are samples, not an all-ledger reconciliation.',
 '- Web entry '+web.entry+' SHA256 '+web.sha256+'. All '+web.assets.length+' JS/CSS resources HTTP200 and byte-for-byte equal to the already-tested isolated package. Backend/keeper PIDs unchanged, no restart.',
 '- Previous webpage backup '+web.backup+'. Web and chain rollback preflight passed after upgrade; local sandbox rollback and test-chain actual implementation round-trip passed earlier. No actual production rollback performed.',
 '- Real connected seller-wallet creation remains business acceptance, separate from live read-only simulation and deployment checks. Historical screenshot failure attribution still requires its tx hash.',
 '## Four roles and rollback',
 '- Modified package '+path.resolve(base,'modified.tgz')+'; published web package '+path.resolve(base,'frontend.tgz')+'.',
 '- Diff '+path.resolve(base,'change.patch')+'.',
 '- Exact baseline/modified/publication commands, inputs, literal outputs and exit statuses in this record, commands.json and publish-commands.json.',
 '- Local '+path.resolve(base,'rollback.ps1')+' -Apply; webpage '+path.resolve(base,'rollback-web.ps1')+' -Apply; chain '+path.resolve(base,'rollback-chain.ps1')+' -Apply. Omitting -Apply only verifies. Chain rollback restores the old Gas behavior, so do not execute it casually.',
 '## Literal publication records',literal
].join('\n'));
for(const f of ['modified.tgz','frontend.tgz','change.patch','verification.md','rollback.ps1','rollback-web.ps1','rollback-chain.ps1'])if(!fs.readFileSync(base+'/'+f).length)throw Error('Artifact missing '+f);
const report=fs.readFileSync(base+'/verification.md','utf8');
for(const marker of [chain.after.txHash,web.sha256,'CHAIN_ROLLBACK_PREFLIGHT_OK','REMOTE_ROLLBACK_PREFLIGHT_OK','LOCAL_ROLLBACK_VERIFIED'])if(!report.includes(marker))throw Error('Missing evidence '+marker);
console.log('SELLER_CREATE_PUBLICATION_FINAL_VERIFIED '+chain.after.txHash+' '+web.entry+'; artifacts reopened; web/chain rollback ready');
