const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),esbuild=req('esbuild'),{Contract,JsonRpcProvider}=req('ethers');
function load(file){const js=esbuild.buildSync({entryPoints:[file],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text,m={exports:{}};new Function('require','module','exports',js)(req,m,m.exports);return m.exports;}
const {createRpcHoldingRiskReader}=load('frontend/src/utils/holdingRiskReader.ts');
const {OptionsSettlementABI}=load('frontend/src/contracts/abis.ts');
const book=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
const urls=['https://bsc-testnet-rpc.publicnode.com','https://data-seed-prebsc-2-s1.bnbchain.org:8545/'];
const reader=createRpcHoldingRiskReader(97,urls,book.OptionsCore,book.MarginRiskReader);
(async()=>{
 const {freshOrder:order,read}=await reader.read(242,0,true);
 let simulation;
 for(const url of urls){
  const provider=new JsonRpcProvider(url,97,{staticNetwork:true});
  try{
   const settlement=new Contract(book.OptionsSettlement,OptionsSettlementABI,provider);
   try{await settlement.earlyExercise.staticCall(242,{from:order.buyer,blockTag:read.blockNumber});simulation={allowed:true};}
   catch(e){simulation={allowed:false,code:e.code,reason:e.revert?.name||e.reason||e.shortMessage};if(e.code!=='CALL_EXCEPTION')continue;}
   break;
  }finally{provider.destroy();}
 }
 const result={broadcast:false,block:read.blockNumber,order,read,earlyExercise:simulation};
 fs.writeFileSync(path.join(__dirname,'live-read.json'),JSON.stringify(result,(_k,v)=>typeof v==='bigint'?v.toString():v,2));
 console.log(JSON.stringify({order:242,block:read.blockNumber,exerciseDelay:Number(order.exerciseDelay),matchedAt:Number(order.matchedAt),status:Number(order.status),marginCallDeadline:Number(order.marginCallDeadline),sellerRisk:read.seller.riskStatus,earlyExercise:simulation,broadcast:false}));
})().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1}).finally(()=>reader.destroy());
