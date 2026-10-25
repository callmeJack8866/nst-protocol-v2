const fs=require('fs'),crypto=require('crypto'),{spawnSync}=require('child_process');
const base='.tmp-deploy/seller-create-20261004',records=[];
function run(command,args,env={}){
 const r=spawnSync(command,args,{env:{...process.env,...env},encoding:'utf8',maxBuffer:15*1024*1024});
 records.push({command,args,env,stdout:r.stdout,stderr:r.stderr,exit:r.status});
 fs.writeFileSync(base+'/publish-commands.json',JSON.stringify(records,null,2));
 console.log(args.join(' ')+' exit='+r.status+'\n'+(r.stdout||'').slice(-900)+(r.stderr||'').slice(-500));
 if(r.status!==0)throw Error('Publication step failed; inspect recorded chain state before retrying');
}
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const manifest=JSON.parse(fs.readFileSync(base+'/files.json'));
for(const item of [...manifest.changed,...manifest.additions])if(sha(item.file)!==item.modifiedHash)throw Error('Source drift '+item.file);
if(sha(base+'/frontend.tgz')!==manifest.packageHash)throw Error('Package drift');
const cli='node_modules/hardhat/internal/cli/cli.js';
fs.copyFileSync(base+'/probe.json',base+'/original/probe.pre-upgrade.json');
run(process.execPath,[cli,'run','--no-compile',base+'/chain-release.ts','--network','bscTestnet'],{SELLER_RELEASE_MODE:'validate'});
run(process.execPath,[base+'/snapshot.cjs','before']);
run(process.execPath,[cli,'run','--no-compile',base+'/chain-release.ts','--network','bscTestnet'],{SELLER_RELEASE_MODE:'deploy'});
run(process.execPath,[base+'/snapshot.cjs','after']);
run(process.execPath,[base+'/probe.cjs'],{COMPARE_CANDIDATE:'0'});
const probe=JSON.parse(fs.readFileSync(base+'/probe.json'));
for(const actor of probe.actors)if(!actor.calls.find(c=>c.gas===5000000)?.success||probe.broadcast!==false)throw Error('Post-upgrade 5m static creation failed');
run(process.execPath,[cli,'run','--no-compile',base+'/chain-release.ts','--network','bscTestnet'],{SELLER_RELEASE_MODE:'rollback-check'});
run(process.execPath,[base+'/release.cjs']);
run('powershell',['-NoProfile','-File',base+'/rollback-web.ps1']);
console.log('SELLER_CREATE_CHAIN_AND_WEB_PUBLISHED; sample creation succeeds at5m; funds/other modules unchanged; rollback preflight passed');
