const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process');
const base='.tmp-deploy/seller-create-20261004',oldStage='.tmp-deploy/buyer-hall-quotes-20261004/stage',records=[];
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function run(command,args,env={}){const r=spawnSync(command,args,{env:{...process.env,...env},encoding:'utf8',maxBuffer:25*1024*1024});records.push({command,args,env,stdout:r.stdout,stderr:r.stderr,exit:r.status});fs.writeFileSync(base+'/commands.json',JSON.stringify(records,null,2));console.log(args.join(' ')+': exit='+r.status+'\n'+(r.stdout||'').slice(-700)+(r.stderr||'').slice(-400));if(r.status!==0)throw Error('Verification failed');}
const cli='node_modules/hardhat/internal/cli/cli.js';
run(process.execPath,[cli,'compile']);
run(process.execPath,[cli,'test','--no-compile','test/SellerOrderCreateGas.test.ts','test/OrderBookModules.test.ts']);
run(process.execPath,[cli,'test','--no-compile','test/MarketplaceFlowRules.test.ts','--grep','public seller order']);
run(process.execPath,['--experimental-strip-types','--test','frontend/src/utils/sellerOrderTransaction.test.ts']);
// Compile the existing TypeScript import graph to a temporary Node test bundle.
const esbuild=require(path.resolve('frontend/node_modules/esbuild'));
esbuild.buildSync({entryPoints:['frontend/src/utils/sellerOrderPresentation.test.ts'],bundle:true,platform:'node',format:'cjs',outfile:base+'/seller-presentation-tests.cjs',external:['ethers']});
run(process.execPath,['--test',base+'/seller-presentation-tests.cjs']);
run(process.execPath,['--test','test/buyer-hall-quotes.test.cjs','test/quote-collapse.test.cjs','test/quote-condition-design.test.cjs']);
run(process.execPath,['--test','test/buyer-hall-quotes.test.cjs','test/quote-collapse.test.cjs','test/quote-condition-design.test.cjs'],{HALL_SOURCE_PREFIX:base+'/stage/',QUOTE_SOURCE_PREFIX:base+'/stage/'});
run(process.execPath,['--experimental-strip-types','--test','frontend/src/utils/marginActions.test.ts','frontend/src/utils/holdingPnl.test.ts','test/margin-risk-calculation.test.mjs','test/seller-order-sync.test.mjs','test/quote-selection-lifecycle.test.mjs','test/order-progress.test.mjs','test/my-order-tab-routing.test.mjs']);
const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
run(process.execPath,[npm,'--prefix','frontend','run','build']);
run(process.execPath,[npm,'--prefix',base+'/stage/frontend','run','build']);
run(process.execPath,[cli,'run','--no-compile',base+'/chain-release.ts','--network','bscTestnet']);
run(process.execPath,[cli,'run','--no-compile',base+'/chain-release.ts','--network','bscTestnet'],{SELLER_RELEASE_MODE:'rollback-check'});
run(process.execPath,[base+'/probe.cjs'],{COMPARE_CANDIDATE:'1'});
const probe=JSON.parse(fs.readFileSync(base+'/probe.json'));
for(const a of probe.actors){if(a.calls.find(c=>c.gas===5000000).success||!a.candidateSimulation.success||a.candidateSimulation.broadcast!==false)throw Error('Live-state comparison failed');}
function inventory(dir,prefix=''){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(item=>{if(['node_modules','dist'].includes(item.name))return[];const name=path.posix.join(prefix,item.name);return item.isDirectory()?inventory(path.join(dir,item.name),name):[name]})}
const modified=inventory(base+'/stage').filter(file=>!fs.existsSync(path.join(oldStage,file))||sha(path.join(oldStage,file))!==sha(path.join(base,'stage',file))).sort();
const allowed=['frontend/src/hooks/useContracts.ts','frontend/src/pages/CreateSellerOrder.tsx','frontend/src/utils/sellerOrderTransaction.ts'];
if(JSON.stringify(modified)!==JSON.stringify(allowed))throw Error('Unexpected web scope '+modified);
const changed=[['contracts/modules/SellerOrderModule.sol','SellerOrderModule.sol'],['frontend/src/hooks/useContracts.ts','useContracts.ts'],['frontend/src/pages/CreateSellerOrder.tsx','CreateSellerOrder.tsx'],['frontend/src/utils/sellerOrderTransaction.ts','sellerOrderTransaction.ts'],['frontend/src/utils/sellerOrderTransaction.test.ts','sellerOrderTransaction.test.ts']];
const additions=['test/SellerOrderCreateGas.test.ts'];let patch='';
for(const[file,backup]of changed){const r=spawnSync('git',['diff','--no-index','--',base+'/original/'+backup,file],{encoding:'utf8'});if(r.status!==1)throw Error('Missing diff');patch+=r.stdout.replace(/^diff --git .*$/m,'diff --git a/'+file+' b/'+file).replace(/^--- .*$/m,'--- a/'+file).replace(/^\+\+\+ .*$/m,'+++ b/'+file);fs.mkdirSync(path.dirname(base+'/patch-rehearsal/'+file),{recursive:true});fs.copyFileSync(base+'/original/'+backup,base+'/patch-rehearsal/'+file)}
for(const file of additions){const lines=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');patch+='diff --git a/'+file+' b/'+file+'\nnew file mode 100644\n--- /dev/null\n+++ b/'+file+'\n@@ -0,0 +1,'+lines.length+' @@\n'+lines.map(l=>'+'+l).join('\n')+'\n'}
fs.writeFileSync(base+'/change.patch',patch);run('git',['apply','--check','--directory='+base+'/patch-rehearsal',base+'/change.patch']);run('git',['apply','--directory='+base+'/patch-rehearsal',base+'/change.patch']);
for(const file of [...changed.map(([f])=>f),...additions]){const normalize=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');if(normalize(file)!==normalize(base+'/patch-rehearsal/'+file))throw Error('Patch replay mismatch '+file);fs.copyFileSync(file,base+'/patch-rehearsal/'+file)}
run('tar',['-czf',base+'/frontend.tgz','-C',base+'/stage/frontend/dist','.']);run('tar',['-tzf',base+'/frontend.tgz']);
run('tar',['-czf',base+'/modified.tgz',...changed.map(([f])=>f),...additions]);run('tar',['-tzf',base+'/modified.tgz']);
const manifest={changedStageFiles:modified,changed:changed.map(([file,backup])=>({file,backup,originalHash:sha(base+'/original/'+backup),modifiedHash:sha(file)})),additions:additions.map(file=>({file,modifiedHash:sha(file)})),packageHash:sha(base+'/frontend.tgz')};
fs.writeFileSync(base+'/files.json',JSON.stringify(manifest,null,2));
run('powershell',['-NoProfile','-File',base+'/rollback.ps1','-Sandbox']);run('powershell',['-NoProfile','-File',base+'/rollback.ps1']);
const chain=JSON.parse(fs.readFileSync(base+'/chain-release.json'));
const literal=records.map(r=>'### '+r.command+' '+r.args.join(' ')+'\nInputs: '+JSON.stringify(r.env||{})+'\nExit: '+r.exit+'\nstdout:\n```text\n'+(r.stdout||'')+'\n```\nstderr:\n```text\n'+(r.stderr||'')+'\n```').join('\n\n');
fs.writeFileSync(base+'/verification.md',[
 '# 卖方主动建单 Gas 阻断修复',
 '',
 '## Findings',
 '- P1: SellerOrderModule._hasActiveSameClassSellerOrder scans every global OrderBook id, returning each full Order tuple. Gas grows with all wallets history. The buyer module already uses its own account index.',
 '- Live read-only simulation: 219 global orders; both sampled wallets have sufficient USDT and vault allowance. Original module fails with 5m and 25m gas, succeeds with 90m. The candidate code, applied ONLY via eth_call state override, succeeds at 5m for both wallets. No user order/fee/approval transaction sent.',
 '- This reproduces an independently confirmed creation blocker; the screenshot transaction hash is still needed to attribute that particular historical revert conclusively.',
 '- Changed seller scan to getSellerOrders(actor), cached validity period. Kept all predicates and duplicate rejection; no early break because accepted RFQs may append old createdAt values. No storage fields, selectors, addresses, fee rules or access controls changed.',
 '- Frontend preflight now uses the same 5m gas limit as the actual send; no increase to 90m, no Gas burn workaround. Receipt must be status1; failure keeps hash, distinguishes stage/exhausted gas, and preserves custom error data. Form now has progress + transaction link and synchronous repeated-click lock.',
 '',
 '## Verification and release state',
 '- Local baseline: 51 unrelated orders, 5m call reverts / 16m call succeeds. Modified: 219 unrelated orders, estimate 840427, used 799811 in the recorded fixture. Exact 51 USDT debit includes 50 margin + 1 creation fee. Local test funds only.',
 '- Contract tests include duplicate/no debit, direction/asset/structure, cancellation/refund/repost, expiry/matched exclusion, nonchronological index, role/margin rules, and actual implementation upgrade + rollback preserving orders/balances/dependencies. Existing OrderBook architecture and public seller order flow also checked.',
 '- ChainID97 proxy '+chain.before.proxy+' original implementation '+chain.before.implementation+'. OpenZeppelin UUPS storage validation passes; runtime 13664 bytes <24576; signer admin role and core/dependency bindings verified. Rollback upgradeTo.staticCall passes, no broadcast.',
 '- Web built in isolated previous-live stage; scope '+manifest.changedStageFiles.join(', ')+'. Root unpublished initial-feed timeout work is not included in this web package. Existing SSR/logic tests and builds pass; no connected-wallet browser or real user creation acceptance claimed.',
 '- Deployment approval requested in this turn and still pending at report generation. No testnet implementation upgrade or website publication performed by verify.cjs. Until upgrade occurs the live creation blocker remains. Candidate state override is simulation, not release.',
 '',
 '## Artifacts',
 '- Modified source '+path.resolve(base,'modified.tgz')+'; frontend '+path.resolve(base,'frontend.tgz')+'.',
 '- Scoped diff '+path.resolve(base,'change.patch')+'; exact inputs/stdout/stderr/exit '+path.resolve(base,'commands.json')+'.',
 '- Local rollback: powershell -NoProfile -File '+path.resolve(base,'rollback.ps1')+' -Apply. Sandboxed restore and working-copy preflight passed; unrelated dirty work retained.',
 '- Chain release is default validate only: node node_modules/hardhat/internal/cli/cli.js run --no-compile '+path.resolve(base,'chain-release.ts')+' --network bscTestnet. Only set SELLER_RELEASE_MODE=deploy after user confirmation. rollback-check remains read-only; rollback sends only after a recorded task upgrade.',
 '',
 '## Literal records',literal
 ].join('\n'));
for(const file of ['modified.tgz','frontend.tgz','change.patch','verification.md','rollback.ps1'])if(!fs.readFileSync(base+'/'+file).length)throw Error('Missing artifact '+file);
console.log('SELLER_CREATE_FIX_VERIFIED: baseline fails/candidate succeeds; contract tests, layout, local upgrade/rollback, frontend builds and artifacts pass; deployment awaiting confirmation');
