const fs=require('node:fs'),path=require('node:path'),{JsonRpcProvider,FetchRequest,Contract,Interface,toBeHex,zeroPadValue}=require('ethers');
const root=path.resolve(__dirname,'../..'),addresses=require(path.join(root,'deployed-addresses.bscTestnet.uups.json'));
const artifact=(file,name)=>require(path.join(root,'artifacts/contracts',file+'.sol',name+'.json')).abi;
const coreAbi=artifact('core/OptionsCore','OptionsCore'),quoteAbi=artifact('modules/QuoteModule','QuoteModule'),settlementAbi=artifact('core/OptionsSettlement','OptionsSettlement'),riskAbi=artifact('readers/MarginRiskReader','MarginRiskReader');
const request=new FetchRequest(process.env.PROBE_RPC||'https://bsc-testnet-rpc.publicnode.com');request.timeout=10000;
const rpc=new JsonRpcProvider(request,97,{staticNetwork:true,batchMaxCount:1}),out={chainId:97,orderId:243};
const clean=x=>JSON.parse(JSON.stringify(x,(_k,v)=>typeof v==='bigint'?v.toString():v));
const save=()=>fs.writeFileSync(path.join(__dirname,'chain-evidence.json'),JSON.stringify(out,null,2));
(async()=>{
 if(Number(await rpc.send('eth_chainId',[]))!==97)throw Error('CHAIN_MISMATCH');
 const head=await rpc.getBlockNumber(),block=await rpc.getBlock(head),core=new Contract(addresses.OptionsCore,coreAbi,rpc);
 out.head={number:head,timestamp:block.timestamp,hash:block.hash};
 const raw=await core.getOrder(243,{blockTag:head});out.order=clean(raw.toObject());out.windows=clean(await core.getInitialWindowDeadlines(243,{blockTag:head}));out.quoteModule=await core.quoteModule({blockTag:head});save();
 out.risk=[];for(const [label,address] of [['old','0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36'],['current',addresses.MarginRiskReader]])for(const id of[242,243]){
   try{const r=await new Contract(address,riskAbi,rpc).getMarginRiskSnapshot(id,false,{blockTag:head});out.risk.push({label,address,orderId:id,result:clean(r.toObject())});}
   catch(e){out.risk.push({label,address,orderId:id,error:e.code,message:e.shortMessage||e.message});}save();
 }
 const entries=[{address:addresses.OptionsCore,iface:new Interface(coreAbi)},{address:out.quoteModule,iface:new Interface(quoteAbi)},{address:addresses.OptionsSettlement,iface:new Interface(settlementAbi)}];
 const events=[];
 for(const entry of entries){
  const topics=[...new Set(entry.iface.fragments.filter(f=>f.type==='event'&&f.inputs.some(x=>x.name==='orderId'&&x.indexed)).map(f=>entry.iface.getEvent(f.format()).topicHash))];
  for(let from=141364561;from<=head;from+=50000){
   const logs=await rpc.getLogs({address:entry.address,fromBlock:from,toBlock:Math.min(head,from+49999),topics:[topics,zeroPadValue(toBeHex(243),32)]});
   for(const log of logs){const p=entry.iface.parseLog(log);events.push({address:entry.address,event:p.name,args:clean(p.args.toObject()),tx:log.transactionHash,blockNumber:log.blockNumber,index:log.index});}
  }
 }
 out.events=events.sort((a,b)=>a.blockNumber-b.blockNumber||a.index-b.index);out.transactions=[];save();
 for(const hash of [...new Set(events.map(e=>e.tx))]){
  const [tx,receipt]=await Promise.all([rpc.getTransaction(hash),rpc.getTransactionReceipt(hash)]);const b=await rpc.getBlock(receipt.blockNumber);let decoded=null;
  for(const entry of entries)try{const p=entry.iface.parseTransaction({data:tx.data});if(p){decoded={name:p.name,args:clean(p.args)};break;}}catch{}
  out.transactions.push({hash,status:receipt.status,blockNumber:receipt.blockNumber,timestamp:b.timestamp,from:tx.from,to:tx.to,selector:tx.data.slice(0,10),decoded,gasUsed:receipt.gasUsed.toString()});save();
 }
 console.log(JSON.stringify({head:out.head,order:{status:out.order.status,buyer:out.order.buyer,seller:out.order.seller,strike:out.order.strikePrice},windows:out.windows,risk:out.risk.map(({result,...r})=>({...r,ok:!!result})),events:out.events,transactions:out.transactions},null,2));
})().catch(e=>{out.failure={code:e.code,message:e.shortMessage||e.message};save();console.error(out.failure);process.exitCode=1;}).finally(()=>rpc.destroy());
