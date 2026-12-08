const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http');
const {PrismaClient}=require('@prisma/client'),{Wallet}=require('ethers');
const dist=process.env.ALERT_STATUS_DIST||path.resolve(__dirname,'../dist'),{deriveIntents,renderMessage,currentNotificationPayload}=require(dist+'/domain'),{createApp}=require(dist+'/api'),{Jobs}=require(dist+'/jobs'),{loadConfig}=require(dist+'/config'),{seal,hash}=require(dist+'/crypto');
const addr=n=>'0x'+n.toString(16).padStart(40,'0'),core=addr(90),buyer=Wallet.createRandom().address.toLowerCase(),seller=Wallet.createRandom().address.toLowerCase(),other=Wallet.createRandom().address.toLowerCase(),key=crypto.randomBytes(32).toString('hex'),now=1794171800000;
const config=loadConfig({ALERTS_CORE_ADDRESS:core,CONTACT_ENCRYPTION_KEY:key,PUBLIC_WEB_URL:'https://nst.test',ALLOWED_ORIGINS:'https://nst.test'});
const pending={id:`97:${core}:245`,chainId:97,contract:core,orderId:245,buyer,seller,status:2,name:'农业银行',code:'601288',quoteCurrency:'CNY',price:'7300000000000000000',strike:'7300000000000000000',feedCycle:'',initialCycle:'initial245',initialDeadline:1794171524,startedAt:1794170924,marginDeadline:0,marginSide:0,decimals:18,outcomes:'实际资金情况待核验',blockNumber:100};
const cancelled={...pending,status:10,blockNumber:101,cancellationReason:'initial_confirmation_timeout',outcomes:'买方 4.0 USDT，卖方 10.0 USDT；回执已核验'};
const directory=path.join(__dirname,'.tmp');fs.mkdirSync(directory,{recursive:true});const file=path.join(directory,`status245-${process.pid}.db`).replaceAll('\\','/'),db=new PrismaClient({datasources:{db:{url:`file:${file}`}}});let server,port,reads=0;
const tokens={};
async function request(wallet){return new Promise((resolve,reject)=>{const q=http.get({host:'127.0.0.1',port,path:'/v1/orders/97/245',headers:{authorization:'Bearer '+tokens[wallet],origin:'https://nst.test'}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}));});q.on('error',reject);});}
before(async()=>{
 for(const sql of fs.readFileSync(path.join(__dirname,'../prisma/migrations/202610250001_init/migration.sql'),'utf8').split(';').map(x=>x.trim()).filter(Boolean))await db.$executeRawUnsafe(sql);
 for(const w of[buyer,seller,other]){tokens[w]=crypto.randomBytes(32).toString('base64url');await db.session.create({data:{digest:hash(tokens[w]),wallet:w,expiresAt:new Date(Date.now()+60000)}});await db.wallet.create({data:{address:w}});}
 await db.orderSnapshot.create({data:{id:cancelled.id,chainId:97,contract:core,orderId:245,buyer,seller,data:JSON.stringify(cancelled),blockNumber:101}});
 const app=createApp(db,config,{send:async()=>{throw Error('NO_REAL_SEND')}},async()=>{reads++;throw Error('RPC_UNAVAILABLE');});await new Promise(r=>{server=app.listen(0,'127.0.0.1',r)});port=server.address().port;
});
after(async()=>{await new Promise(r=>server.close(r));await db.$disconnect();for(const s of['','-wal','-shm'])if(fs.existsSync(file+s))fs.unlinkSync(file+s);});
test('buyer and seller cancellation results require no action and omit the entire deadline line',()=>{
 const rows=deriveIntents(pending,cancelled,config.web,'cancel245').filter(r=>r.kind==='result');assert.equal(rows.length,2);assert.deepEqual(rows.map(r=>r.wallet).sort(),[buyer,seller].sort());
 for(const row of rows){assert.equal(row.actionable,false);assert.equal(row.deadline,null);assert.equal(row.payload.action,'无需操作，可查看退款记录');const text=renderMessage(row.payload,'initial');assert.match(text,/无需操作，可查看退款记录/);assert.match(text,/#245 因卖方未在期限内确认初始价格，订单已取消/);assert.ok(!text.includes('截止'));assert.match(row.payload.link,/orderId=245&task=result/);}
});
test('all cancellation reasons including legacy queued payloads have no deadline; pending seller retains actual deadline',()=>{
 const legacy={orderId:245,asset:'农业银行',status:10,title:'订单已取消',action:'查看资金',responsible:'买卖双方',deadline:123,link:config.web};
 const normalized=currentNotificationPayload('result',legacy,cancelled,seller);assert.equal(normalized.deadline,null);assert.equal(normalized.responsible,'无需操作');assert.ok(!renderMessage(legacy,'initial').includes('截止'));
 const confirm=deriveIntents(null,pending,config.web,'pending245').find(x=>x.kind==='initial_confirm');assert.equal(confirm.deadline,pending.initialDeadline);assert.match(renderMessage(confirm.payload,'initial'),new RegExp(new Date(pending.initialDeadline*1000).toISOString().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
 const unlimited=deriveIntents(null,{...pending,initialDeadline:0},config.web,'no-limit').find(x=>x.kind==='initial_confirm');assert.equal(unlimited.deadline,null);assert.match(renderMessage(unlimited.payload,'initial'),/链上未设置/);
});
test('persisted acknowledged deliveries remain readable while RPC fails; participants see no foreign contact data',async()=>{
 for(const wallet of[buyer,seller]){
  const intent=deriveIntents(pending,cancelled,config.web,'cancel245api').find(r=>r.wallet===wallet),taskId='receipt-'+wallet;
  await db.task.create({data:{id:taskId,snapshotId:cancelled.id,wallet,kind:'result',cycle:'cancel245api',state:'active',actionable:false,startedAt:new Date(now),deadline:null,initialAt:new Date(now),payload:JSON.stringify({...intent.payload,action:'旧文案',responsible:'买卖双方'})}});
  for(const kind of['email','telegram']){const channel=await db.channel.create({data:{wallet,kind,encrypted:seal(key,'private-contact'),masked:'SECRET_CONTACT'}});await db.outbox.create({data:{taskId,channelId:channel.id,channelVersion:1,phase:'initial',state:'sent',availableAt:new Date(now),dispatchedAt:new Date(now),providerId:'ack',errorCode:'CHAIN_STATE_UNVERIFIED'}});}
 }
 for(const wallet of[buyer,seller]){const r=await request(wallet);assert.equal(r.status,200);assert.equal(r.body.source,'confirmed-records');assert.ok(r.body.recordedAt);const own=r.body.records.find(x=>x.recipient==='self');assert.equal(own.action,'无需操作，可查看退款记录');assert.equal(own.actionable,false);assert.equal(own.deadline,null);assert.equal(own.deliveries.length,2);assert.ok(own.deliveries.every(d=>d.state==='sent'&&d.errorCode===null&&d.confirmedAt));const counterpart=r.body.records.find(x=>x.recipient==='counterparty');assert.equal(counterpart.summary,'发送已确认');assert.equal(counterpart.deliveries,undefined);assert.ok(!JSON.stringify(r.body).includes('SECRET_CONTACT'));}
 assert.equal(reads,0);assert.equal((await request(other)).status,403);assert.equal(reads,0);
});
test('records only trust configured chain/core snapshots and return a specific read failure for missing data',async()=>{
 const original=await db.orderSnapshot.findUnique({where:{id:cancelled.id}});await db.orderSnapshot.delete({where:{id:cancelled.id}});
 await db.orderSnapshot.create({data:{...original,id:'foreign:245',contract:addr(99)}});
 const r=await request(seller);assert.equal(r.status,503);assert.equal(r.body.code,'ALERT_RECORDS_UNAVAILABLE');assert.equal(reads,1);
 await db.orderSnapshot.delete({where:{id:'foreign:245'}});await db.orderSnapshot.create({data:original});
});
test('a recovered delivery clears its current error but preserves attempt evidence and does not resend after restart',async()=>{
 const s={...cancelled,id:`97:${core}:246`,orderId:246},sent=[],j=new Jobs(db,config,{send:async(kind,to,text)=>{sent.push({kind,text});return{state:'sent',providerId:'new-ack'};}},async()=>s,()=>new Date(now));
 await j.record({...s,status:2},'before246','h');await j.record(s,'cancel246','h');await j.queue();
 const tasks=await db.task.findMany({where:{snapshotId:s.id,kind:'result'}});await db.outbox.updateMany({where:{taskId:{in:tasks.map(t=>t.id)}},data:{errorCode:'CHAIN_STATE_UNVERIFIED'}});
 while(await j.deliverOne()){}assert.equal(sent.length,4);for(const r of sent){assert.match(r.text,/无需操作，可查看退款记录/);assert.ok(!r.text.includes('截止'));}
 const rows=await db.outbox.findMany({where:{taskId:{in:tasks.map(t=>t.id)}}});assert.ok(rows.every(r=>r.state==='sent'&&r.errorCode===null&&r.providerId==='new-ack'));
 const restarted=new Jobs(db,config,j.transport,async()=>s,()=>new Date(now));await restarted.record(s,'cancel246','h');await restarted.queue();assert.equal(await restarted.deliverOne(),false);assert.equal(sent.length,4);
});
