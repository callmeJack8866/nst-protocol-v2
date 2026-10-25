// Read-only integration of the exact deployed service build, with an in-memory store.
const fs=require('fs'),path=require('path');
const db=path.join(__dirname,'backend/funding-dist/config/database.js');
const store=new Map();
require.cache[require.resolve(db)]={id:db,filename:db,loaded:true,exports:{__esModule:true,default:{keyValue:{
 findUnique:async({where})=>store.has(where.key)?{value:store.get(where.key)}:null,
 upsert:async({where,create,update})=>{store.set(where.key,store.has(where.key)?update.value:create.value);return {};}
}}}};
const addresses=require('./backend/src/services/nst-funding-abi.json').addresses;
process.env.NST_OPTIONS_CORE_CONTRACT=addresses.core;
process.env.BSC_TESTNET_RPC_URL='https://bsc-testnet-rpc.publicnode.com';
const {getFundingLedger}=require('./backend/funding-dist/services/nst-funding.service.js');
async function main(){
 const id=Number(process.argv[2]||213);let ledger;
 const deadline=Date.now()+180000;
 while(Date.now()<deadline){
  ledger=await getFundingLedger(id,97);
  console.log(JSON.stringify({orderId:id,from:ledger.fromBlock,to:ledger.toBlock,records:ledger.records.length,complete:ledger.complete,issues:ledger.unresolved?.length||0,error:ledger.error}));
  if(ledger.complete)break;
  await new Promise(r=>setTimeout(r,5000));
 }
 fs.writeFileSync(path.join(__dirname,`live-ledger-${id}.json`),JSON.stringify(ledger,null,2));
 if(!ledger.complete)throw Error(`Ledger #${id} incomplete`);
 console.log(`LIVE_LEDGER_OK: #${id} complete coverage ${ledger.fromBlock}-${ledger.toBlock}; ${ledger.records.length} receipt records; no transaction submitted`);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.message);process.exit(1);});
