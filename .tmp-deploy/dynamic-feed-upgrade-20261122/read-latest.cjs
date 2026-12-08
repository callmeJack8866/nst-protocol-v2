const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JsonRpcProvider,FetchRequest,Contract,Interface,getAddress,getBytes,hexlify,zeroPadValue,keccak256,parseUnits}=require('ethers');
const read=f=>JSON.parse(fs.readFileSync(path.join(__dirname,f),'utf8'));
const v=read('result.json'),plan=read('preflight.json'),call=read('rollback-call.json'),artifact=read('FeedProtocol.json');
const slot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const UUPS=new Interface(['event Upgraded(address indexed implementation)','function upgradeTo(address)']);
const endpoints=['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-1-s1.bnbchain.org:8545/'];
const connect=url=>{const f=new FetchRequest(url);f.timeout=7000;f.setThrottleParams({maxAttempts:1});return new JsonRpcProvider(f,97,{staticNetwork:true,batchMaxCount:1,cacheTimeout:-1});};
async function verify(p){
  assert.equal(BigInt(await p.send('eth_chainId',[])),97n);
  const [r,dep,storage,code]=await Promise.all([p.getTransactionReceipt(v.upgrade.hash),p.getTransactionReceipt(v.deploy.hash),p.getStorage(v.proxy,slot),p.getCode(v.newImpl)]);
  assert.equal(r?.status,1);assert.equal(r.blockHash,v.upgrade.blockHash);assert.equal(r.logs.length,1);assert.equal(r.logs[0].address,v.proxy);
  assert.equal(UUPS.parseLog(r.logs[0])?.args[0],v.newImpl);assert.equal(dep?.status,1);assert.equal(dep.contractAddress,v.newImpl);
  assert.equal(getAddress('0x'+storage.slice(-40)),v.newImpl);assert.equal(keccak256(code),v.newCodeHash);
  const bytes=getBytes(code);assert.equal(bytes.length,24538);
  for(const i of [7311,7561,10714]){assert.equal(hexlify(bytes.slice(i,i+32)),zeroPadValue(v.newImpl,32).toLowerCase());bytes.fill(0,i,i+32);}
  assert.equal(keccak256(bytes),plan.normalizedRuntimeHash);
  return {chainId:97,block:r.blockNumber,upgrade:r.hash,implementation:v.newImpl};
}
(async()=>{
  assert.ok(v.verified);assert.deepEqual(v.before,v.after);assert.equal(plan.beforeResult.error,'InvalidStatus');assert.equal(v.lateCall.error,'RequestExpired');
  if(process.argv.includes('--rollback-check')){
    assert.equal(call.to,v.proxy);assert.equal(call.from,plan.signer);assert.equal(call.data,UUPS.encodeFunctionData('upgradeTo',[v.oldImpl]));
    let last;
    for(const url of endpoints){const p=connect(url);try{
       await verify(p);assert.equal(keccak256(await p.getCode(v.oldImpl)),v.oldCodeHash);
       const tx={from:call.from,to:call.to,data:call.data};assert.equal(await p.call(tx),'0x');
       const estimatedGas=String(await p.estimateGas(tx));
       const report={passed:true,readOnly:true,chainId:97,target:v.proxy,current:v.newImpl,restore:v.oldImpl,estimatedGas};
       fs.writeFileSync(path.join(__dirname,'rollback-verification.json'),JSON.stringify(report,null,2)+'\n');
       console.log('ROLLBACK_CHECK_OK '+JSON.stringify(report));return;
    }catch(e){last=e;}finally{p.destroy();}}
    throw last;
  }
  const results=[];
  for(const url of endpoints){const p=connect(url);try{results.push({url,...await verify(p)});}finally{p.destroy();}}
  const p=connect(endpoints[0]);
  try{
    const b=await p.getBlock('latest'),feed=new Contract(v.proxy,artifact.abi,p),row=await feed.getFeedRequest(1866,{blockTag:b.number});
    assert.equal(row.orderId,254n);assert.equal(row.finalized,false);assert.ok(row.deadline<BigInt(b.timestamp));
    const tx={from:plan.signer,to:v.proxy,data:feed.interface.encodeFunctionData('submitExternalConsensus',[1866,parseUnits('7.21',18)]),blockTag:b.number};
    await assert.rejects(p.call(tx),e=>feed.interface.parseError(e.data)?.name==='RequestExpired');
    console.log('RECHECK_OK '+JSON.stringify({results,latestBlock:b.number,lateError:'RequestExpired',receiptBlockStateCapturedAtDeployment:true}));
  }finally{p.destroy();}
})().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;});
