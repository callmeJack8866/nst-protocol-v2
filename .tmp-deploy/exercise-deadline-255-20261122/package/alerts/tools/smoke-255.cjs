const assert=require('node:assert/strict'),crypto=require('node:crypto');
require('dotenv').config({path:'/etc/nst-alerts/alerts.env',override:true});
const {PrismaClient}=require('@prisma/client'),{createApp}=require('../dist/api'),{loadConfig}=require('../dist/config'),{hash}=require('../dist/crypto'),{renderMessage}=require('../dist/domain');
const config=loadConfig(),db=new PrismaClient({datasources:{db:{url:'file:'+process.argv[2]}}});let server;
(async()=>{
 const snapshot=await db.orderSnapshot.findFirstOrThrow({where:{orderId:255,chainId:97,contract:config.chain.core.toLowerCase()}});
 const restore=await db.task.findFirstOrThrow({where:{snapshotId:snapshot.id,kind:'exercise'}}),payload=JSON.parse(restore.payload);
 const body=renderMessage(payload,'initial');assert.match(body,/卖方发起行权喂价截止时间：2026-11-20 05:01:32（北京时间）/);assert.doesNotMatch(body,/11-27|08:10/);
 const app=createApp(db,config,{send:async()=>{throw Error('NO_REAL_SEND');}},async()=>{throw Error('NO_RPC_REQUIRED_FOR_ACKED_HISTORY');});await new Promise(r=>{server=app.listen(0,'127.0.0.1',r);});
 for(const role of ['buyer','seller']){
  const wallet=snapshot[role],token=crypto.randomBytes(32).toString('base64url');await db.session.create({data:{digest:hash(token),wallet,expiresAt:new Date(Date.now()+60000)}});
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/v1/orders/97/255',{headers:{authorization:'Bearer '+token}});assert.equal(r.status,200);
  const row=(await r.json()).records.find(x=>x.kind==='exercise');assert.equal(row.state,'completed');assert.equal(row.deadlineType,'seller_exercise_feed');assert.equal(row.deadline,'2026-11-19T21:01:32.000Z');
  if(role==='seller'){assert.deepEqual(row.deliveries.map(x=>x.kind).sort(),['email','telegram']);assert.ok(row.deliveries.every(x=>x.state==='sent'));}else assert.equal(row.deliveries,undefined);
  console.log(JSON.stringify({acceptance:'255-isolated-prod-db',role,deadline:row.deadline,state:row.state,acknowledgedChannels:row.deliveries?.map(d=>d.kind),realSends:0}));
 }
})().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(async()=>{if(server)await new Promise(r=>server.close(r));await db.$disconnect();});
