const { test }=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const {PrismaClient}=require('@prisma/client'),{randomBytes}=require('node:crypto');
const dist=process.env.EXERCISE_ALERT_DIST||path.resolve(__dirname,'../dist');
const {deriveIntents,renderMessage,taskStillValid,verifiedExerciseDeadline}=require(dist+'/domain');
const {Jobs}=require(dist+'/jobs'),{createApp}=require(dist+'/api'),{loadConfig}=require(dist+'/config'),{seal,hash}=require(dist+'/crypto');
const addr=n=>'0x'+n.toString(16).padStart(40,'0'), core=addr(9), buyer=addr(1),seller=addr(2),request=1795121492,deadline=1795122092,expiry=1795738200;
const key='ab'.repeat(32),config=loadConfig({ALERTS_CORE_ADDRESS:core,CONTACT_ENCRYPTION_KEY:key,PUBLIC_WEB_URL:'https://nst.test'});
const s={id:`97:${core}:255`,chainId:97,contract:core,orderId:255,buyer,seller,status:5,name:'农业银行',code:'601288',quoteCurrency:'CNY',price:'7730000000000000000',strike:'7280000000000000000',feedCycle:'',initialCycle:'init255',startedAt:1795118893,initialDeadline:0,marginDeadline:0,marginSide:0,decimals:18,outcomes:'--',blockNumber:143705729,observedAt:request,exerciseRequested:true,exerciseRequestAt:request,exerciseDeadline:deadline,finalDeadline:expiry};
function intent(snapshot=s){return deriveIntents(null,snapshot,config.web,'event255').find(x=>x.kind==='exercise');}

test('separates application and expiry deadlines; verifies cycle, exact date and post-application lifecycle',()=>{
 const i=intent();assert.equal(i.wallet,seller);assert.equal(i.deadline,deadline);assert.equal(i.startedAt,request);assert.equal(i.cycle,`buyer-exercise:${request}`);
 const text=renderMessage(i.payload,'initial');assert.match(text,/卖方发起行权喂价截止时间：2026-11-20 05:01:32（北京时间）/);assert.doesNotMatch(text,/11-27|08:10|UTC/);
 assert.equal(intent({...s,exerciseRequested:false}).deadline,expiry);
 assert.equal(intent({...s,exerciseRequestAt:undefined,exerciseDeadline:undefined}),undefined);
 assert.equal(intent({...s,exerciseFeedStarted:true}),undefined);
 assert.equal(taskStillValid('exercise',i.payload,{...s,exerciseFeedStarted:true},i.cycle),false);
 assert.equal(taskStillValid('exercise',i.payload,{...s,exerciseRequestAt:request+30},i.cycle),false);
 const legacy={...i.payload,exerciseRequestAt:undefined,deadlineType:undefined,deadline:expiry};
 assert.equal(verifiedExerciseDeadline(legacy),null);assert.equal(taskStillValid('exercise',legacy,s,i.cycle),false);
});

test('one exercise reaches email and TG with the identical deadline, dedupes, and history ignores stale DB deadlines',async()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'nst-exercise-')),db=new PrismaClient({datasources:{db:{url:'file:'+path.join(folder,'case.db')}}});let server;
 try{
  for(const sql of fs.readFileSync(path.join(__dirname,'../prisma/migrations/202610250001_init/migration.sql'),'utf8').split(';').map(x=>x.trim()).filter(Boolean))await db.$executeRawUnsafe(sql);
  for(const address of[buyer,seller])await db.wallet.create({data:{address}});
  for(const kind of['email','telegram'])await db.channel.create({data:{wallet:seller,kind,encrypted:seal(key,kind+'-test-only'),masked:'fixture',verifiedAt:new Date((request-100)*1000)}});
  let now=new Date((request+30)*1000),found=s;
  const sent=[],jobs=new Jobs(db,config,{send:async(kind,to,body,link)=>{sent.push({kind,to,body,link});return{state:'sent',providerId:'fixture-'+kind};}},async()=>found,()=>now);
  await jobs.record(s,'true255','fixture');await jobs.queue();while(await jobs.deliverOne()){};
  assert.deepEqual(sent.map(r=>r.kind).sort(),['email','telegram']);assert.equal(sent[0].body,sent[1].body);
  assert.ok(sent[0].body.includes('卖方发起行权喂价截止时间：2026-11-20 05:01:32（北京时间）'));assert.equal(sent[0].link,sent[1].link);
  await jobs.record(s,'true255','fixture');await jobs.queue();assert.equal(await jobs.deliverOne(),false);
  found={...s,status:6,exerciseRequested:false};now=new Date((deadline+70)*1000);await jobs.record(found,'done255','fixture');
  const task=await db.task.findFirstOrThrow({where:{kind:'exercise'}});assert.equal(task.state,'completed');
  await db.task.update({where:{id:task.id},data:{deadline:new Date(expiry*1000)}});
  const token=randomBytes(32).toString('base64url');await db.session.create({data:{digest:hash(token),wallet:seller,expiresAt:new Date(Date.now()+60000)}});
  const app=createApp(db,config,jobs.transport,async()=>{throw Error('NO_CHAIN_READ_FOR_HISTORICAL_DELIVERIES')});
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve)});
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/orders/97/255',{headers:{authorization:'Bearer '+token}});
  assert.equal(response.status,200);const {records}=await response.json(),row=records.find(r=>r.kind==='exercise');
  assert.equal(row.deadlineType,'seller_exercise_feed');assert.equal(row.deadline,new Date(deadline*1000).toISOString());assert.equal(row.state,'completed');
  assert.ok(row.deliveries.every(d=>d.state==='sent'));assert.equal(sent.length,2);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.$disconnect();fs.rmSync(folder,{recursive:true,force:true});}
});
