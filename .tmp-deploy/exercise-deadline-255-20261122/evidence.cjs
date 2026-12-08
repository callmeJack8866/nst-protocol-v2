const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JsonRpcProvider,FetchRequest,Contract,Interface,zeroPadValue,toBeHex}=require('ethers');
const local=path.join(__dirname,'../https-ip-20261025/audit-exercise-deadline-255-20261122.json'),audit=JSON.parse(JSON.parse(fs.readFileSync(local)).stdout);
const task=audit.tasks[0],point=task.source[0],id=255,settlement='0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60',core='0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB';
const abi=require('../../services/trade-alerts/src/generated/abi.json'),iface=new Interface(abi.settlement),f=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');f.timeout=8000;f.setThrottleParams({maxAttempts:1});
const p=new JsonRpcProvider(f,97,{staticNetwork:true,batchMaxCount:1});
(async()=>{
 assert.equal(BigInt(await p.send('eth_chainId',[])),97n);assert.equal(audit.tasks.length,1);assert.equal(task.state,'completed');assert.equal(task.source.length,1);assert.equal(point.exerciseRequested,true);
 const [block,logs,order,configAddress]=await Promise.all([p.getBlock(point.blockNumber),p.getLogs({address:settlement,topics:[iface.getEvent('OrderStatusChanged').topicHash,zeroPadValue(toBeHex(id),32)],fromBlock:point.blockNumber,toBlock:point.blockNumber}),new Contract(core,abi.core,p).getOrder(id),new Contract(settlement,abi.settlement,p).config({blockTag:point.blockNumber})]);
 assert.equal(block.timestamp,point.observedAt);const event=logs.find(l=>{const x=iface.parseLog(l).args;return x.reason==='ex'&&Number(x.newStatus)===5;});assert.ok(event);
 const [tx,receipt,window]=await Promise.all([p.getTransaction(event.transactionHash),p.getTransactionReceipt(event.transactionHash),new Contract(configAddress,['function closingFeedDeadline() view returns(uint256)'],p).closingFeedDeadline({blockTag:point.blockNumber})]);
 const start=Number(iface.parseLog(event).args.timestamp);assert.equal(start,block.timestamp);assert.equal(tx.to.toLowerCase(),settlement.toLowerCase());assert.equal(tx.from.toLowerCase(),order.buyer.toLowerCase());assert.equal(tx.data,new Interface(['function earlyExercise(uint256)']).encodeFunctionData('earlyExercise',[id]));assert.equal(receipt.status,1);assert.equal(receipt.blockHash,block.hash);
 const actualDeadline=start+Number(window),legacyDeadline=Number(order.expiryTimestamp)+Number(window);
 assert.equal(point.finalDeadline,legacyDeadline);assert.equal(task.deadline,legacyDeadline*1000);assert.equal(actualDeadline,1795122092);
 const v={verified:true,chainId:97,contract:core.toLowerCase(),orderId:id,blockNumber:point.blockNumber,blockHash:block.hash,transaction:event.transactionHash,buyerExerciseAt:start,window:Number(window),actualDeadline,legacyDeadline,taskId:task.id,sourceEventId:task.sourceEventId,deliveryStates:task.deliveries.map(({channel,state,phase,attempts})=>({channel,state,phase,attempts})),writes:0};
 fs.writeFileSync(path.join(__dirname,'chain-evidence.json'),JSON.stringify(v,null,2)+'\n');console.log(JSON.stringify(v));
})().catch(e=>{console.error(e.shortMessage??e.message);process.exitCode=1;}).finally(()=>p.destroy());
