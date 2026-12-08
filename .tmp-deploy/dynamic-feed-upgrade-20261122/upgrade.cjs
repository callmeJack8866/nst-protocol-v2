const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {ethers,upgrades,artifacts,network}=require('hardhat');
const root=path.resolve(__dirname,'../..');
const proxy='0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498';
// Baseline pinned to the Oct 18 multi-contract receipt, not the older Oct 13 tier rollout.
const oldImpl='0x641EB59DAa9699B868a61141b1d4F7a94A8311B4';
const oldHash='0x015d009095bee99817faff4d7ba4c269cdb93afb4cdeccc34bc38ec938dfbda5';
const authorizedSigner='0xeaDD55Cf2eCaA09f2667d5a53DD1e825F05777a0';
const runtimeHash='0x2ad13201514f756b3c81b70be9e36f699602bb39e4002ad34be1c20fc0b01e95';
const sourceHash='ade3f43662e383b5305ca61c74f6f597d61a2dbf1941d696ea151d459b28ad93';
const slot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const key='contracts/feed/FeedProtocol.sol:FeedProtocol';
const H=(s)=>createHash('sha256').update(s).digest('hex');
const F=(name)=>path.join(__dirname,name);
const json=(_,value)=>typeof value==='bigint'?String(value):value;
const write=(name,obj,exclusive=false)=>fs.writeFileSync(F(name),JSON.stringify(obj,json,2)+'\n',{flag:exclusive?'wx':'w'});
const read=(name)=>JSON.parse(fs.readFileSync(F(name),'utf8'));
const contract=(address,abi,provider=ethers.provider)=>new ethers.Contract(address,abi,provider);
const I=new ethers.Interface(['function upgradeTo(address)','function proxiableUUID() view returns(bytes32)','event Upgraded(address indexed implementation)']);
const impl=async(p,tag='latest')=>ethers.getAddress('0x'+(await p.getStorage(proxy,slot,tag)).slice(-40));
const requestId=1866, orderId=254;
const cap=ethers.parseEther('0.03');
let provider, wallet, artifact, selectedPlan;
const delay=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function poll(read,timeout=45000) {
  const end=Date.now()+timeout;
  do { const result=await read();if(result)return result;await delay(900); } while(Date.now()<end);
  throw Error('Timed out reading chain evidence; inspect saved transaction hashes only');
}

async function bytecode() {
  const build=await artifacts.getBuildInfo(key);assert.ok(build);assert.equal(build.solcVersion,'0.8.20');
  const source=build.input.sources['contracts/feed/FeedProtocol.sol'].content;
  assert.equal(H(source),sourceHash);assert.equal(H(fs.readFileSync(path.join(root,'contracts/feed/FeedProtocol.sol'))),sourceHash);
  const target=build.output.contracts['contracts/feed/FeedProtocol.sol'].FeedProtocol;
  assert.equal(artifact.deployedBytecode,'0x'+target.evm.deployedBytecode.object);
  const refs=Object.values(target.evm.deployedBytecode.immutableReferences).flat().sort((a,b)=>a.start-b.start);
  assert.deepEqual(refs.map(r=>[r.start,r.length]),[[7311,32],[7561,32],[10714,32]]);
  assert.equal(ethers.keccak256(artifact.deployedBytecode),runtimeHash);
  assert.equal(ethers.dataLength(artifact.deployedBytecode),24538);
  assert.ok(ethers.dataLength(artifact.deployedBytecode)<=24576);
  return {build,refs};
}
async function verifiedCode(p,address,blockTag='latest') {
  const runtime=await p.getCode(address,blockTag), bytes=ethers.getBytes(runtime);
  assert.equal(bytes.length,24538);
  for(const offset of [7311,7561,10714]){
    assert.equal(ethers.hexlify(bytes.slice(offset,offset+32)),ethers.zeroPadValue(address,32).toLowerCase());
    bytes.fill(0,offset,offset+32);
  }
  assert.equal(ethers.keccak256(bytes),runtimeHash);
  return ethers.keccak256(runtime);
}
function independent() {
  const a=new URL(network.config.url);
  const alts=['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-1-s1.bnbchain.org:8545/'];
  const fetch=new ethers.FetchRequest(alts.find(url=>new URL(url).hostname!==a.hostname));
  fetch.timeout=7000;fetch.setThrottleParams({maxAttempts:1});
  return new ethers.JsonRpcProvider(fetch,97,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});
}
async function state(p,blockTag) {
  const feed=contract(proxy,artifact.abi,p), at={blockTag};
  const [config,token,core,paused,nextRequestId,admin,operator,tiers,requests,sample]=await Promise.all([
    feed.config(at),feed.usdt(at),feed.optionsCore(at),feed.paused(at),feed.nextRequestId(at),feed.hasRole(ethers.ZeroHash,authorizedSigner,at),
    feed.hasRole(ethers.id('FEED_OPERATOR_ROLE'),authorizedSigner,at),Promise.all([0,1,2,3].map(t=>feed.tierConfigs(t,at))),
    feed.getOrderFeedRequests(orderId,at),feed.getFeedRequest(requestId,at),
  ]);
  const orderAbi=(await artifacts.readArtifact('OptionsCore')).abi;
  const [usdtBalance,order,coreFeedRole]=await Promise.all([
    contract(token,['function balanceOf(address) view returns(uint256)'],p).balanceOf(proxy,at),
    contract(core,orderAbi,p).getOrder(orderId,at),
    contract(core,orderAbi,p).hasRole(ethers.id('FEED_PROTOCOL_ROLE'),proxy,at),
  ]);
  const orderFields=['orderId','status','buyer','seller','notionalUSDT','initialMargin','currentMargin','buyerCurrentMargin','buyerInitialMargin','strikePrice','lastFeedPrice','expiryTimestamp','marginCallDeadline','buyerMarginCallDeadline','sellerMarginCallDeadline','marginCallSide'];
  return {config,token,core,paused,nextRequestId,admin,operator,coreFeedRole,tiers:tiers.map(row=>[...row]),requests:[...requests],sample:{...sample.toObject()},usdtBalance,order:Object.fromEntries(orderFields.map(k=>[k,order[k]]))};
}
async function simulateLate(p,blockTag) {
  const f=contract(proxy,artifact.abi,p), row=await f.getFeedRequest(requestId,{blockTag});
  const block=await p.getBlock(blockTag);assert.ok(block);
  assert.equal(row.orderId,BigInt(orderId));assert.equal(Number(row.feedType),1);
  assert.equal(row.finalized,false);assert.ok(BigInt(block.timestamp)>row.deadline);
  try {
    const out=await p.call({to:proxy,from:authorizedSigner,data:f.interface.encodeFunctionData('submitExternalConsensus',[requestId,ethers.parseUnits('7.21',18)]),blockTag});
    return {reverted:false,output:out,requestId,blockNumber:block.number};
  }catch(e){
    const data=e?.data??e?.error?.data??e?.info?.error?.data?.data??e?.info?.error?.data;
    const core=new ethers.Interface((await artifacts.readArtifact('OptionsCore')).abi);
    const error=typeof data==='string'?(f.interface.parseError(data)?.name??core.parseError(data)?.name):undefined;
    return {reverted:true,error:error??e?.code??'UNKNOWN',selector:typeof data==='string'?data.slice(0,10):undefined,requestId,blockNumber:block.number};
  }
}

async function preflight() {
  assert.equal(await impl(provider),oldImpl);assert.equal(ethers.keccak256(await provider.getCode(oldImpl)),oldHash);
  assert.equal(await contract(oldImpl,I).proxiableUUID(),slot);
  const {build}=await bytecode();
  await upgrades.validateUpgrade(proxy,await ethers.getContractFactory('FeedProtocol'),{kind:'uups'});
  const block=await provider.getBlock('latest');assert.ok(block);
  const alternate=independent();
  try { assert.equal(BigInt(await alternate.send('eth_chainId',[])),97n);assert.equal(await impl(alternate,block.number),oldImpl); }
  finally{alternate.destroy();}
  const before=await state(provider,block.number);
  assert.equal(before.admin,true);assert.equal(before.operator,true);assert.equal(before.coreFeedRole,true);assert.equal(before.paused,false);
  assert.equal(before.core,'0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB');
  assert.deepEqual(before.tiers[3],[1n,1n,ethers.parseEther('0.1'),ethers.parseEther('0.9'),ethers.parseEther('1')]);
  const balance=await provider.getBalance(authorizedSigner), pending=await provider.getTransactionCount(authorizedSigner,'pending');
  assert.equal(await provider.getTransactionCount(authorizedSigner,'latest'),pending,'inspect pending wallet transaction first');
  const deployGas=await provider.estimateGas({from:authorizedSigner,data:artifact.bytecode});
  const gasPrice=(await provider.getFeeData()).gasPrice;assert.ok(gasPrice && gasPrice>0n);
  assert.ok(deployGas*gasPrice*14n/10n<cap && balance>=cap,'deployment budget not available');
  const beforeResult=await simulateLate(provider,block.number);
  console.log('BASELINE_SIMULATION '+JSON.stringify({beforeResult,orderStatus:before.order.status,deadline:before.sample.deadline,operator:before.operator},json));
  assert.ok(!beforeResult.reverted||beforeResult.error==='InvalidStatus','unexpected baseline response; review before deploying');
  const plan={chainId:97,proxy,oldImpl,oldHash,signer:authorizedSigner,creationHash:ethers.keccak256(artifact.bytecode),normalizedRuntimeHash:runtimeHash,size:24538,sourceHash,solc:build.solcLongVersion,storageLayoutValidated:true,blockNumber:block.number,before,beforeResult,balance,nonce:pending,deployGas,gasPrice,budgetWei:cap,chainWrites:0};
  write('preflight.json',plan);write('old-runtime.json',{address:oldImpl,hash:oldHash,bytecode:await provider.getCode(oldImpl,block.number)});
  write('FeedProtocol.json',artifact);
  const oz=path.join(root,'.openzeppelin','bsc-testnet.json');
  if(!fs.existsSync(F('original-bsc-testnet.json')))fs.copyFileSync(oz,F('original-bsc-testnet.json'),fs.constants.COPYFILE_EXCL);
  const d=fs.readFileSync(path.join(__dirname,'../dynamic-feed-single-flight-20261122/change.patch'),'utf8').split(/(?=^diff --git )/m)[0];
  assert.match(d,/^diff --git a\/contracts\/feed\/FeedProtocol.sol /);fs.writeFileSync(F('change.patch'),d);
  console.log('PREFLIGHT_OK '+JSON.stringify({proxy,oldImpl,block:block.number,codeBytes:24538,fee:before.tiers[3][4],balance,deployGas,gasPrice,beforeResult},json));
}

async function broadcast(label,{to,data},budget=cap) {
  const file=label+'.json';assert.ok(!fs.existsSync(F(file)),'prior transaction hash exists; inspect its receipt');
  const nonce=await provider.getTransactionCount(authorizedSigner,'pending');
  assert.equal(nonce,await provider.getTransactionCount(authorizedSigner,'latest'),'existing pending signer transaction');
  const gasEstimate=await provider.estimateGas({from:authorizedSigner,to,data});
  const gasLimit=gasEstimate*12n/10n, gasPrice=(await provider.getFeeData()).gasPrice;
  assert.ok(gasPrice!==null && gasPrice>0n && gasLimit*gasPrice<=budget);
  assert.ok(await provider.getBalance(authorizedSigner)>=gasLimit*gasPrice);
  const tx={to,data,chainId:97,nonce,gasLimit,gasPrice,value:0n,type:0};
  const raw=await wallet.signTransaction(tx),hash=ethers.keccak256(raw);
  const record={hash,nonce,to:to??null,signer:wallet.address,gasEstimate,gasLimit,gasPrice,chainId:97,expectedAddress:to?undefined:ethers.getCreateAddress({from:wallet.address,nonce})};
  write(file,record,true);
  console.log(`JOURNALED ${label} ${hash}`);
  const sent=await provider.broadcastTransaction(raw);assert.equal(sent.hash,hash);
  const receipt=await poll(async()=>{
    const r=await provider.getTransactionReceipt(hash);
    if(r&&BigInt(await provider.send('eth_blockNumber',[]))>=BigInt(r.blockNumber)+1n)return r;
  });
  assert.equal(receipt.status,1);
  write(file,{...record,receipt:receipt.toJSON()});
  console.log(`CONFIRMED ${label} ${hash} block=${receipt.blockNumber}`);
  return receipt;
}
async function apply() {
  assert.equal(process.env.NST_FEED_CHAIN97_UPGRADE,'execute-preflighted-feed-only');
  selectedPlan=read('preflight.json');assert.ok(selectedPlan.storageLayoutValidated);
  assert.equal(await impl(provider),oldImpl);assert.equal(ethers.keccak256(await provider.getCode(oldImpl)),oldHash);
  assert.equal(ethers.keccak256(artifact.bytecode),selectedPlan.creationHash);
  const current=await state(provider,await provider.getBlockNumber());
  assert.equal(current.admin,true);assert.deepEqual(JSON.parse(JSON.stringify(current.tiers,json)),selectedPlan.before.tiers);
  assert.equal(await provider.getTransactionCount(authorizedSigner,'pending'),selectedPlan.nonce);
  assert.ok(!fs.existsSync(F('deploy.json'))&&!fs.existsSync(F('upgrade.json')),'prior hash exists; verify, do not repeat');
  const deployment=await broadcast('deploy',{data:artifact.bytecode});
  const address=deployment.contractAddress;assert.equal(address,read('deploy.json').expectedAddress);
  const code=await verifiedCode(provider,address);assert.equal(await contract(address,I).proxiableUUID(),slot);
  assert.equal(await impl(provider),oldImpl,'proxy changed after preflight');
  const data=I.encodeFunctionData('upgradeTo',[address]);
  await provider.call({from:authorizedSigner,to:proxy,data});
  console.log('DEPLOYED_BYTECODE_VERIFIED '+JSON.stringify({address,code}));
  await broadcast('upgrade',{to:proxy,data},cap-(deployment.fee??0n));
  await verify();
}

async function verify() {
  const plan=read('preflight.json'), deployment=read('deploy.json'), upgrade=read('upgrade.json');
  const [deployReceipt,upgradeReceipt,upgradeTx]=await Promise.all([provider.getTransactionReceipt(deployment.hash),provider.getTransactionReceipt(upgrade.hash),provider.getTransaction(upgrade.hash)]);
  assert.ok(deployReceipt&&upgradeReceipt&&upgradeTx);assert.equal(deployReceipt.status,1);assert.equal(upgradeReceipt.status,1);
  assert.equal(deployReceipt.contractAddress,deployment.expectedAddress);assert.equal(deployReceipt.from,authorizedSigner);
  const newImpl=deployReceipt.contractAddress;
  assert.equal(upgradeTx.from,authorizedSigner);assert.equal(upgradeTx.to,proxy);assert.equal(upgradeTx.chainId,97n);assert.equal(upgradeTx.value,0n);
  assert.equal(upgradeTx.data,I.encodeFunctionData('upgradeTo',[newImpl]));
  assert.deepEqual(upgradeReceipt.logs.map(e=>({address:e.address,name:I.parseLog(e)?.name,newImpl:I.parseLog(e)?.args[0]})),[{address:proxy,name:'Upgraded',newImpl}]);
  const preBlock=upgradeReceipt.blockNumber-1,postBlock=upgradeReceipt.blockNumber;
  assert.equal(await impl(provider,preBlock),oldImpl);assert.equal(await impl(provider,postBlock),newImpl);
  const alternate=independent();
  try {assert.equal(BigInt(await alternate.send('eth_chainId',[])),97n);await poll(async()=>BigInt(await alternate.send('eth_blockNumber',[]))>=BigInt(postBlock),15000);assert.equal(await impl(alternate,postBlock),newImpl);assert.equal((await alternate.getTransactionReceipt(upgrade.hash))?.blockHash,upgradeReceipt.blockHash);}
  finally{alternate.destroy();}
  const codeHash=await verifiedCode(provider,newImpl,postBlock), before=await state(provider,preBlock),after=await state(provider,postBlock);
  assert.deepEqual(after,before,'protected state differed across the upgrade block');
  const historicalLate=await simulateLate(provider,preBlock);assert.ok(!historicalLate.reverted||historicalLate.error==='InvalidStatus');
  const late=await simulateLate(provider,postBlock);assert.equal(late.error,'RequestExpired');
  const { readDynamicFeedGate }=frontendGate();const frontend=await readDynamicFeedGate(provider,{chainId:97,spender:proxy,orderId,volume:false});
  assert.equal(frontend.state,'ready','current webpage must recognize the exact deployed policy for #254');
  const report={verified:true,chainId:97,proxy,oldImpl,newImpl,oldCodeHash:oldHash,newCodeHash:codeHash,migrationCall:false,
    before,after,preflightLateCall:plan.beforeResult,historicalLateCall:historicalLate,lateCall:late,frontend,unchanged:true,secondaryRpcVerified:true,
    deploy:deployReceipt.toJSON(),upgrade:upgradeReceipt.toJSON(),deployGas:deployReceipt.gasUsed,upgradeGas:upgradeReceipt.gasUsed,totalGasFee:(deployReceipt.fee??0n)+(upgradeReceipt.fee??0n),orderTransactions:0};
  write('result.json',report);
  write('rollback-call.json',{chainId:97,from:authorizedSigner,to:proxy,value:'0',currentImplementation:newImpl,restoreImplementation:oldImpl,data:I.encodeFunctionData('upgradeTo',[oldImpl]),warning:'Restoring the old implementation re-enables late dynamic callbacks. Check tasks before executing.'});
  console.log('READ_ONLY_BASELINE '+JSON.stringify(historicalLate,json));
  console.log('UPGRADE_VERIFIED '+JSON.stringify({proxy,oldImpl,newImpl,deploy:deployment.hash,upgrade:upgrade.hash,late,frontend,totalGasFee:report.totalGasFee},json));
}
function frontendGate() {
  const ts=require('typescript'),f=path.join(root,'frontend/src/utils/dynamicFeedPayment.ts');
  const raw=fs.readFileSync(f,'utf8'),m={exports:{}};
  new Function('require','module','exports',ts.transpileModule(raw,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(require,m,m.exports);
  return m.exports;
}
async function rollbackCheck() {
  const report=read('result.json'), call=read('rollback-call.json');assert.equal(await impl(provider),report.newImpl);
  assert.equal(call.from,authorizedSigner);assert.equal(call.to,proxy);assert.equal(call.data,I.encodeFunctionData('upgradeTo',[oldImpl]));
  assert.equal(ethers.keccak256(await provider.getCode(oldImpl)),oldHash);
  assert.equal(await provider.call({from:authorizedSigner,to:proxy,data:call.data}),'0x');
  const estimatedGas=await provider.estimateGas({from:authorizedSigner,to:proxy,data:call.data});
  write('rollback-verification.json',{passed:true,readOnly:true,chainId:97,target:proxy,current:report.newImpl,restore:oldImpl,estimatedGas});
  console.log('ROLLBACK_CHECK_OK '+String(estimatedGas));
}
async function recheck() {
  // Reopen the receipt-block state captured immediately after confirmation.
  // Later pruned RPCs can verify receipts and latest state without pretending to be archival.
  const result=read('result.json'), plan=read('preflight.json');assert.ok(result.verified);
  const [d,u]=await Promise.all([provider.getTransactionReceipt(read('deploy.json').hash),provider.getTransactionReceipt(read('upgrade.json').hash)]);
  assert.ok(d&&u);assert.deepEqual(d.toJSON(),result.deploy);assert.deepEqual(u.toJSON(),result.upgrade);
  assert.equal(d.status,1);assert.equal(u.status,1);assert.equal(d.contractAddress,result.newImpl);
  const event=I.parseLog(u.logs[0]);assert.equal(event.name,'Upgraded');assert.equal(event.args[0],result.newImpl);
  assert.equal(await impl(provider),result.newImpl);assert.equal(await verifiedCode(provider,result.newImpl),result.newCodeHash);
  assert.deepEqual(result.before,result.after);assert.equal(plan.beforeResult.error,'InvalidStatus');assert.equal(result.lateCall.error,'RequestExpired');
  const independentRpc=independent();
  try {
    assert.equal(BigInt(await independentRpc.send('eth_chainId',[])),97n);
    assert.equal(await impl(independentRpc),result.newImpl);
    assert.equal((await independentRpc.getTransactionReceipt(u.hash))?.blockHash,u.blockHash);
    assert.equal(await verifiedCode(independentRpc,result.newImpl),result.newCodeHash);
  } finally { independentRpc.destroy(); }
  const block=await provider.getBlock('latest'),late=await simulateLate(provider,block.number);
  assert.equal(late.error,'RequestExpired');
  console.log('RECHECK_OK '+JSON.stringify({upgrade:u.hash,actualBlock:u.blockNumber,checkedAtBlock:block.number,late,receiptBlockStateCapturedAtDeployment:true,independentRpc:true},json));
}
async function importManifest() {
  const report=read('result.json');assert.ok(report.verified);assert.equal(await impl(provider),report.newImpl);
  await verifiedCode(provider,report.newImpl);
  await upgrades.forceImport(proxy,await ethers.getContractFactory('FeedProtocol'),{kind:'uups'});
  await upgrades.validateUpgrade(proxy,await ethers.getContractFactory('FeedProtocol'),{kind:'uups'});
  console.log('LOCAL_MANIFEST_IMPORTED '+report.newImpl);
}
async function rollbackApply() {
  assert.equal(process.env.NST_FEED_CHAIN97_ROLLBACK,'restore-previous-feed-runtime');
  await rollbackCheck();
  const call=read('rollback-call.json');
  const receipt=await broadcast('rollback',{to:proxy,data:call.data});
  assert.equal(await impl(provider,receipt.blockNumber),oldImpl);
  console.log('ROLLBACK_VERIFIED '+receipt.hash);
}
async function main() {
  provider=ethers.provider;assert.equal(network.name,'bscTestnet');assert.equal(BigInt(await provider.send('eth_chainId',[])),97n);
  assert.equal((await provider.getNetwork()).chainId,97n);
  artifact=await artifacts.readArtifact(key);
  const step=process.env.NST_FEED_UPGRADE_STEP??'preflight';
  if(step==='apply'){assert.ok(process.env.PRIVATE_KEY);wallet=new ethers.Wallet(process.env.PRIVATE_KEY);assert.equal(wallet.address,authorizedSigner);await bytecode();return apply();}
  if(step==='rollback-apply'){assert.ok(process.env.PRIVATE_KEY);wallet=new ethers.Wallet(process.env.PRIVATE_KEY);assert.equal(wallet.address,authorizedSigner);return rollbackApply();}
  if(step==='verify')return verify();
  if(step==='recheck')return recheck();
  if(step==='import-manifest')return importManifest();
  if(step==='rollback-check')return rollbackCheck();
  if(step==='preflight')return preflight();
  throw Error('Unknown upgrade step');
}
main().catch(e=>{console.error(JSON.stringify({message:e?.shortMessage??e?.message??'Operation failed',code:e?.code,method:e?.payload?.method,rpcCode:e?.error?.code??e?.info?.error?.code,rpcMessage:e?.error?.message??e?.info?.error?.message}));process.exitCode=1;});
