const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {FetchRequest,JsonRpcProvider,Interface}=require('ethers'),{FeedProtocol}=require('../../deployed-addresses.bscTestnet.uups.json');
const proofFile=path.join(__dirname,'chain-evidence.json'),data=JSON.parse(fs.readFileSync(proofFile,'utf8'));
const url='https://data-seed-prebsc-1-s1.bnbchain.org:8545/', f=new FetchRequest(url);f.timeout=6500;f.setThrottleParams({maxAttempts:1});
const rpc=new JsonRpcProvider(f,97,{staticNetwork:true,batchMaxCount:1}),iface=new Interface(['event FeedFinalized(uint256 indexed requestId,uint256 finalPrice,uint256 timestamp)']);
(async()=>{
 assert.equal(Number(await rpc.send('eth_chainId',[])),97);
 await Promise.all(data.records.map(async row=>{
  const candidate=row.ledgerEvents.find(e=>e.source==='core'&&e.name==='OrderStatusChanged'&&e.args.oldStatus==='5'&&e.args.newStatus==='6');
  const receipt=await rpc.getTransactionReceipt(candidate.transactionHash);
  assert.equal(receipt?.status,1);assert.equal(receipt.hash,candidate.transactionHash);
  const event=receipt.logs.filter(l=>l.address.toLowerCase()===FeedProtocol.toLowerCase()).map(l=>{try{return iface.parseLog(l)}catch{return null}}).find(e=>e?.name==='FeedFinalized');
  assert.ok(event);assert.equal(Number(event.args.requestId),row.requestId);assert.equal(String(event.args.finalPrice),row.priceRaw);
  assert.equal(Number(event.args.timestamp),row.settledAt);assert.equal(row.profile.validNodes,1);
  row.txHash=receipt.hash;row.verifiedAtBlock=receipt.blockNumber;
 }));
 fs.writeFileSync(proofFile,JSON.stringify(data,null,2)+'\n');
 console.log(JSON.stringify({chainId:97,rpc:url,rows:data.records.map(r=>({id:r.orderId,request:r.requestId,price:r.price,validNodes:r.profile.validNodes,txHash:r.txHash,block:r.verifiedAtBlock})),chainWrites:0}));
})().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;}).finally(()=>rpc.destroy());
