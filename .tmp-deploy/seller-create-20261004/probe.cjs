const fs=require('fs'),{JsonRpcProvider,Contract,FetchRequest}=require('ethers');
const req=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');req.timeout=25000;
const p=new JsonRpcProvider(req,97,{staticNetwork:true,batchMaxCount:1});
const base='.tmp-deploy/seller-create-20261004';
const abi=file=>JSON.parse(fs.readFileSync('artifacts/contracts/'+file+'.sol/'+file.split('/').pop()+'.json')).abi;
function error(e){return {code:e.code,message:e.message,data:e.data,providerError:e.info?.error};}
(async()=>{
 const core=new Contract('0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',abi('core/OptionsCore'),p);
 const cfg=new Contract('0x680F9a83e9BD7DD395c64BB486aBAF4521DcCf7D',abi('core/Config'),p);
 const token=new Contract('0x6ae0833E637D1d99F3FCB6204860386f6a6713C0',['function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)','function decimals() view returns(uint8)'],p);
 const book=new Contract('0x1ce19539D591D8D9Ab543b3A838d8771B21fDE2D',['function nextOrderId() view returns(uint256)'],p);
 const block=await p.getBlock('latest'),report={chainId:97,blockNumber:block.number,timestamp:block.timestamp,blockGasLimit:String(block.gasLimit),broadcast:false,orderCount:Number(await book.nextOrderId())-1,config:{},actors:[]};
 for(const key of ['creationFee','minMarginRate','minExerciseDelay','maxExerciseDelay','maxConsecutiveDays','minArbitrationWindow','maxArbitrationWindow'])report.config[key]=String(await cfg[key]());
 for(const actor of ['0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC','0x27ACB338cdA60B3C164365239b2eBc01001340D8']){
  const item={actor,balance:String(await token.balanceOf(actor)),allowance:String(await token.allowance(actor,'0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223')),sellerOrders:Array.from(await core.getSellerOrders(actor),Number),calls:[]};
  const args=['贵州茅台','600519','上交所','中国大陆','6.80',0,500n*10n**18n,block.timestamp+90*86400,500,50n*10n**18n,100,500,100,0,0,0,0,0,0,0,0,0,await token.getAddress(),0,0,3,10,Number(report.config.minArbitrationWindow),12*3600,false,1,0];
  const data=core.interface.encodeFunctionData('createSellerOrder',args),tx={from:actor,to:await core.getAddress(),data};
  for(const gas of [5000000,25000000,90000000]){
   try {const result=await p.send('eth_call',[{...tx,gas:'0x'+gas.toString(16)},'latest']);item.calls.push({gas,success:true,result});}
   catch(e){item.calls.push({gas,success:false,error:error(e)});}
  }
  try{item.estimate=String(BigInt(await p.send('eth_estimateGas',[{...tx,gas:'0x55d4a80'}])))}catch(e){item.estimateError=error(e)}
  if(process.env.COMPARE_CANDIDATE==='1'){
   const record=JSON.parse(fs.readFileSync(base+'/chain-release.json'));
   const artifactPath='artifacts/contracts/modules/SellerOrderModule.sol/SellerOrderModule';
   const artifact=JSON.parse(fs.readFileSync(artifactPath+'.json'));
   const dbg=JSON.parse(fs.readFileSync(artifactPath+'.dbg.json'));
   const path=require('path'),info=JSON.parse(fs.readFileSync(path.resolve(path.dirname(artifactPath),dbg.buildInfo)));
   const refs=info.output.contracts['contracts/modules/SellerOrderModule.sol'].SellerOrderModule.evm.deployedBytecode.immutableReferences;
   let bytes=Buffer.from(artifact.deployedBytecode.slice(2),'hex');
   for(const locations of Object.values(refs))for(const ref of locations){
    const value=Buffer.from(record.before.implementation.slice(2).padStart(ref.length*2,'0'),'hex');
    value.copy(bytes,ref.start);
   }
   const override={[record.before.implementation]:{code:'0x'+bytes.toString('hex')}};
   try{
    const result=await p.send('eth_call',[{...tx,gas:'0x4c4b40'},'latest',override]);
    item.candidateSimulation={gas:5000000,success:true,result,stateOverride:true,broadcast:false};
   }catch(e){item.candidateSimulation={gas:5000000,success:false,error:error(e),stateOverride:true,broadcast:false};}
  }
  report.actors.push(item);
 }
 fs.writeFileSync(base+'/probe.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>p.destroy());
