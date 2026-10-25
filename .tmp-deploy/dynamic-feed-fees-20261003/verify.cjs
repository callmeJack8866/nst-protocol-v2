const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process');
const base='.tmp-deploy/dynamic-feed-fees-20261003',oldStage='.tmp-deploy/dynamic-risk-20261003/stage';let records=[];
function run(command,args,env={}){const r=spawnSync(command,args,{env:{...process.env,...env},encoding:'utf8',maxBuffer:25*1024*1024});records.push({command,args,env,stdout:r.stdout,stderr:r.stderr,exit:r.status});fs.writeFileSync(`${base}/commands.json`,JSON.stringify(records,null,2));console.log(`${args.join(' ')}: exit=${r.status}\n${(r.stdout||'').slice(-800)}${(r.stderr||'').slice(-700)}`);if(r.status!==0)throw Error('Verification command failed');return r;}
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
run(process.execPath,[`${base}/live-read.cjs`]);
run(process.execPath,['--test','test/dynamic-feed-payment.test.cjs']);
run(process.execPath,['--test','test/dynamic-feed-payment.test.cjs'],{FEED_SOURCE_PREFIX:`${base}/stage/`});
run(process.execPath,['node_modules/hardhat/internal/cli/cli.js','test','--no-compile','test/FeedProtocol.test.ts','test/VolumeBasedFeed.test.ts']);
run(process.execPath,['--test','test/dynamic-risk-ui.test.cjs']);
run(process.execPath,['test/option-buyer-margin.test.cjs']);
run(process.execPath,['--experimental-strip-types','--test','frontend/src/utils/marginActions.test.ts','frontend/src/utils/holdingPnl.test.ts','test/margin-risk-calculation.test.mjs','test/seller-order-sync.test.mjs','test/quote-selection-lifecycle.test.mjs','test/order-progress.test.mjs']);
const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
run(process.execPath,[npm,'--prefix','frontend','run','build']);
run(process.execPath,[npm,'--prefix',`${base}/stage/frontend`,'run','build']);
run(process.execPath,['--test','test/dynamic-feed-payment.test.cjs'],{FEED_SOURCE_PREFIX:`${base}/stage/`,FEED_PREVIEW_DIR:`${base}/preview`});
const css=fs.readdirSync(`${base}/stage/frontend/dist/assets`).find(f=>f.endsWith('.css'));fs.copyFileSync(`${base}/stage/frontend/dist/assets/${css}`,`${base}/preview/style.css`);
function inventory(dir,prefix=''){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(item=>{if(['node_modules','dist'].includes(item.name))return[];const name=path.posix.join(prefix,item.name);return item.isDirectory()?inventory(path.join(dir,item.name),name):[name]})}
const modified=inventory(`${base}/stage`).filter(file=>!fs.existsSync(path.join(oldStage,file))||sha(path.join(oldStage,file))!==sha(path.join(base,'stage',file))).sort();
const allowed=['frontend/src/components/DynamicFeedPaymentDetails.tsx','frontend/src/pages/MyOrders.tsx','frontend/src/utils/dynamicFeedPayment.ts'];
if(JSON.stringify(modified)!==JSON.stringify(allowed))throw Error(`Unexpected web scope ${modified}`);
const changed=[['frontend/src/pages/MyOrders.tsx','MyOrders.root.tsx'],['test/FeedProtocol.test.ts','FeedProtocol.test.ts'],['test/VolumeBasedFeed.test.ts','VolumeBasedFeed.test.ts']];
const additions=['frontend/src/utils/dynamicFeedPayment.ts','frontend/src/components/DynamicFeedPaymentDetails.tsx','test/dynamic-feed-payment.test.cjs'];
let patch='';
for(const[file,backup]of changed){const r=spawnSync('git',['diff','--no-index','--',`${base}/original/${backup}`,file],{encoding:'utf8'});if(r.status!==1)throw Error('Missing diff');patch+=r.stdout.replace(/^diff --git .*$/m,`diff --git a/${file} b/${file}`).replace(/^--- .*$/m,`--- a/${file}`).replace(/^\+\+\+ .*$/m,`+++ b/${file}`);fs.mkdirSync(path.dirname(`${base}/patch-rehearsal/${file}`),{recursive:true});fs.copyFileSync(`${base}/original/${backup}`,`${base}/patch-rehearsal/${file}`)}
for(const file of additions){const lines=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');patch+=`diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map(l=>'+'+l).join('\n')}\n`}
fs.writeFileSync(`${base}/change.patch`,patch);run('git',['apply','--check',`--directory=${base}/patch-rehearsal`,`${base}/change.patch`]);run('git',['apply',`--directory=${base}/patch-rehearsal`,`${base}/change.patch`]);
for(const file of [...changed.map(([f])=>f),...additions]){const normalize=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(normalize(file)!==normalize(`${base}/patch-rehearsal/${file}`))throw Error('Patch replay mismatch '+file);fs.copyFileSync(file,`${base}/patch-rehearsal/${file}`)}
run('tar',['-czf',`${base}/frontend.tgz`,'-C',`${base}/stage/frontend/dist`,'.']);run('tar',['-tzf',`${base}/frontend.tgz`]);
run('tar',['-czf',`${base}/modified.tgz`,...changed.map(([f])=>f),...additions]);run('tar',['-tzf',`${base}/modified.tgz`]);
const manifest={changedStageFiles:modified,changed:changed.map(([file,backup])=>({file,backup,originalHash:sha(`${base}/original/${backup}`),modifiedHash:sha(file)})),additions:additions.map(file=>({file,modifiedHash:sha(file)})),packageHash:sha(`${base}/frontend.tgz`)};
fs.writeFileSync(`${base}/files.json`,JSON.stringify(manifest,null,2));
run('powershell',['-NoProfile','-File',`${base}/rollback.ps1`,'-Sandbox']);run('powershell',['-NoProfile','-File',`${base}/rollback.ps1`]);
console.log('DYNAMIC_FEED_PAYMENT_PACKAGE_VERIFIED: live fee; receipt costs; scoped UI; contract charges; patch and local rollback verified');
