const fs=require('fs'),path=require('path'),dotenv=require('dotenv');
const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../frontend/.env.production')));
const base=(env.VITE_FEED_ENGINE_API_URL||'').replace(/\/$/,'');
const headers={'x-api-key':env.VITE_FEED_ENGINE_API_KEY||''};
async function main(){
 const route=process.argv[2]||'funding',id=Number(process.argv[3]||216);
 const url=route==='existing'?`${base}/api/nst/orders?limit=1`:`${base}/api/nst/order/${id}/funding?chainId=97`;
 let result;
 const deadline=Date.now()+180000;
 do {
  const response=await fetch(url,{headers,signal:AbortSignal.timeout(8000)});result=await response.json();
  if(response.status!==200||!result.success)throw Error(`HTTP ${response.status}: ${result.error||'API failed'}`);
  if(route==='existing'){console.log('EXISTING_API_OK: authenticated NST orders HTTP 200; compatibility retained');return;}
  const l=result.ledger;console.log(JSON.stringify({http:response.status,orderId:l.orderId,records:l.records.length,from:l.fromBlock,to:l.toBlock,complete:l.complete,issues:l.unresolved?.length||0}));
  if(l.complete){fs.writeFileSync(path.join(__dirname,`served-ledger-${id}.json`),JSON.stringify(l,null,2));console.log(`SERVED_LEDGER_OK: #${id} authenticated funding API complete; no funds transaction submitted`);return;}
  await new Promise(r=>setTimeout(r,5000));
 }while(Date.now()<deadline);
 throw Error('Served ledger sync did not complete within verification window');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
