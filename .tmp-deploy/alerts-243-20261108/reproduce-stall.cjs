const fs=require('node:fs'),path=require('node:path'),{Interface}=require('ethers'),{ChainReader}=require('./baseline/dist/chain'),{loadConfig}=require('./baseline/dist/config');
const addresses=require('../../deployed-addresses.bscTestnet.uups.json'),abi=require('./baseline/dist/generated/abi.json'),audit=JSON.parse(fs.readFileSync('../https-ip-20261025/audit-alerts-243-20261108.json','utf8'));
const prior=JSON.parse(audit.stdout.split('\n').find(s=>s.startsWith('{"audit243":'))).audit243.snapshots[0];
const c=loadConfig({ALERTS_RPC_URL:'https://bsc-testnet-rpc.publicnode.com',ALERTS_CORE_ADDRESS:addresses.OptionsCore,ALERTS_SETTLEMENT_ADDRESS:addresses.OptionsSettlement,ALERTS_FEED_ADDRESS:addresses.FeedProtocol,ALERTS_VOLUME_ADDRESS:addresses.VolumeBasedFeed,ALERTS_MARGIN_READER_ADDRESS:'0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36'}),reader=new ChainReader({orderSnapshot:{findUnique:async()=>({data:JSON.stringify(prior.data)})}},c);
(async()=>{
 const sources=[['core',addresses.OptionsCore],['settlement',addresses.OptionsSettlement],['feed',addresses.FeedProtocol],['volume',addresses.VolumeBasedFeed]].map(([name,address])=>({address,iface:new Interface(abi[name])}));
 const logs=(await reader.provider.getLogs({address:sources.map(s=>s.address),fromBlock:141364561,toBlock:141414560})).sort((a,b)=>a.blockNumber-b.blockNumber||a.index-b.index),events=[];
 for(const log of logs){const entry=sources.find(s=>s.address.toLowerCase()===log.address.toLowerCase());let p;try{p=entry.iface.parseLog(log);}catch{}if(p?.args.orderId)events.push({orderId:Number(p.args.orderId),event:p.name,block:log.blockNumber,tx:log.transactionHash});}
 const first=events[0];if(!first)throw Error('NO_NEXT_ORDER_EVENT');let failure;
 try{await reader.read(first.orderId,first.block);}catch(e){failure={code:e.code,message:e.shortMessage||e.message};}
 const result={cursor:141364560,nextOrderEvent:first,oldReader:c.chain.marginReader,baselineFailure:failure};
 const{ChainReader:FixedReader}=require('./modified/dist/chain'),fixed=new FixedReader({orderSnapshot:{findUnique:async()=>({data:JSON.stringify(prior.data)})}},{...c,chain:{...c.chain,marginReader:addresses.MarginRiskReader}});
 try{const s=await fixed.read(first.orderId,first.block,{includeRisk:false});result.modifiedHistoricalRead={status:s.status,orderId:s.orderId,block:s.blockNumber,marginRate:s.marginRate??null,reader:addresses.MarginRiskReader};}finally{fixed.destroy();}
 fs.writeFileSync(path.join(__dirname,'root-cause-reproduction.json'),JSON.stringify(result,null,2));console.log(result);if(!failure)throw Error('BASELINE_DID_NOT_REPRODUCE');
})().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(()=>reader.destroy());
