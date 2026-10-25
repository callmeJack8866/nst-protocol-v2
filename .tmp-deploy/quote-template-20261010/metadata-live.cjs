const fs=require('fs'),path=require('path'),dotenv=require('dotenv');
const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../frontend/.env.production')));
async function main(){
 const response=await fetch(env.VITE_FEED_ENGINE_API_URL.replace(/\/$/,'')+'/api/nst/order/216/funding?chainId=97',{headers:{'x-api-key':env.VITE_FEED_ENGINE_API_KEY||''},signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('Funding HTTP '+response.status);
 const body=await response.json();if(!body.success||body.ledger?.orderId!==216)throw Error('Funding response mismatch');
 const event=body.ledger.events.find(event=>event.source==='core'&&event.name==='InitialFeedPriceReady');
 if(!event||Number(event.args.timestamp)<=0)throw Error('No initial price proof');
 console.log(JSON.stringify({http:response.status,orderId:216,event:event.name,source:event.source,timestamp:event.args.timestamp,transactionHash:event.transactionHash,complete:body.ledger.complete,transactionBroadcast:false}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
