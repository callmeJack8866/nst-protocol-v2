const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{fork,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),{PrismaClient}=require(path.join(service,'node_modules/@prisma/client'));
const children=[],logs=[];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
  const {createServer}=require('node:net');const reservation=createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  for(const role of['api','worker']){const child=fork(path.join(service,'dist',role+'.js'),[],{cwd:service,env:{...process.env,PORT:String(port)},execArgv:['-r',path.join(__dirname,'smoke-preload.cjs')],stdio:['ignore','pipe','pipe','ipc']});child.stdout.on('data',b=>logs.push(role+': '+b));child.stderr.on('data',b=>logs.push(role+': '+b));children.push(child);}
  let policy;for(let i=0;i<80;i++){try{policy=await fetch(`http://127.0.0.1:${port}/v1/policy`,{signal:AbortSignal.timeout(500)}).then(r=>r.json());if(policy.workerHealthy)break;}catch{}await sleep(100);}
  assert.ok(policy?.workerHealthy);assert.equal(policy.enabled,false);assert.equal(policy.required,false);assert.equal(policy.ready,false);assert.equal(policy.emailReady,false);assert.equal(policy.telegramReady,false);
  const db=new PrismaClient();try{assert.equal(await db.channel.count(),0);assert.equal(await db.outbox.count(),0);assert.equal(await db.chainCursor.count(),0);console.log('DISABLED_API_WORKER_SMOKE_OK noBindings=true noMessages=true noChainCursor=true');}finally{await db.$disconnect();}
  console.log(logs.join('').trim());
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{for(const child of children)if(child.connected)child.send('stop');await Promise.all(children.map(child=>new Promise(resolve=>{if(child.exitCode!==null)return resolve();const timer=setTimeout(()=>{child.kill();process.exitCode=1;resolve();},8000);child.once('exit',code=>{clearTimeout(timer);if(code!==0)process.exitCode=1;resolve();});})));});
