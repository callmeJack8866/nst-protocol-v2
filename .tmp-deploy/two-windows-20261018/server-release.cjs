const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Client}=require('./tools/node_modules/ssh2');
const root=__dirname,remote='/home/ubuntu/releases/feed-nst-two-windows-20261018';
const mode=process.argv[2];if(!['stage','restage','apply','verify'].includes(mode))throw Error('Expected stage/restage/apply/verify');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const gate=read('F:/Unstandardized_Products/FeedEngine/.deploy-tmp/two-windows-20261018/verification.json');
if(gate.checks.some(c=>c.exitCode!==0)||gate.runtimeSizeGate.some(c=>!c.deployable))throw Error('Release gate not green');
if(mode==='apply'){
 const chain=read(path.join(root,'chain-release.json'));
 if(!chain.existingOrdersAndVaultUnchanged||chain.steps.some(s=>!s.upgraded))throw Error('Chain upgrade not verified');
}
const lines=fs.readFileSync('contracts/临时服务器.md','utf8').split(/\r?\n/).map(s=>s.trim());
const password=lines[lines.indexOf('密码')+1];if(!password||lines.indexOf('密码')<0)throw Error('Missing credential');
const conn=new Client();
const exec=command=>new Promise((resolve,reject)=>conn.exec(command,(e,stream)=>{
 if(e)return reject(e);let out='';stream.on('data',d=>out+=d);stream.stderr.on('data',d=>out+=d);
 stream.on('close',code=>{out=out.replaceAll(password,'***');console.log(out);if(code!==0)return reject(Error('Remote exit '+code+': '+out));resolve(out)});
}));
const put=(sftp,local,name)=>new Promise((resolve,reject)=>sftp.fastPut(local,remote+'/'+name,e=>e?reject(e):resolve()));
conn.on('ready',async()=>{try{
 let output='';
 if(mode==='stage'||mode==='restage'){
  if(mode==='stage')await exec(`test ! -e ${remote} && mkdir -p ${remote}/package && chmod 700 ${remote}`);
  else await exec(`test -d ${remote}/package && test ! -e ${remote}/backup-manifest.json && test ! -e ${remote}/installed.json`);
  const sftp=await new Promise((resolve,reject)=>conn.sftp((e,s)=>e?reject(e):resolve(s)));
  const expectations=['nst-sync.service','event-listener.service'].flatMap(name=>[['src','ts'],['dist','js']].map(([dir,ext])=>({path:'backend/'+dir+'/services/'+name+'.'+ext,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'remote-original',name+'.'+ext))).digest('hex')})));
  fs.writeFileSync(path.join(root,'baseline-expectations.json'),JSON.stringify(expectations));
  for(const [file,name]of [['server-package.tgz','package.tgz'],['server-package-manifest.json','manifest.json'],['server-worker.cjs','worker.cjs'],['baseline-expectations.json','baseline-expectations.json']])await put(sftp,path.join(root,file),name);
  output=await exec(`set -e; tar -xzf ${remote}/package.tgz -C ${remote}/package; node ${remote}/worker.cjs prepare; node ${remote}/worker.cjs rollback-rehearse`);
 }else if(mode==='apply'){
  output=await exec(`set -e; node ${remote}/worker.cjs apply; pm2 restart feedengine-backend; pm2 restart nst-initial-feed-keeper; pm2 save`);
 }else{
  await exec(`node -e 'const fs=require("fs"),c=require("crypto");const rows=JSON.parse(fs.readFileSync("${remote}/backup-manifest.json","utf8"));for(const r of rows){if(c.createHash("sha256").update(fs.readFileSync(r.target)).digest("hex")!==r.sha256)throw Error("Live hash mismatch: "+r.path)}console.log("LIVE_RELEASE_HASHES_OK "+rows.length)'`);
  output=await exec("set -e; pm2 list; curl -fsS http://127.0.0.1:3001/health; curl -fsS -o /dev/null -w '\\nfeed=%{http_code}\\n' http://127.0.0.1/; curl -fsS -o /dev/null -w 'nst=%{http_code}\\n' http://127.0.0.1/nst/; pm2 logs nst-initial-feed-keeper --lines 12 --nostream");
 }
 fs.writeFileSync(path.join(root,'server-'+mode+'.json'),JSON.stringify({at:new Date().toISOString(),remote,mode,output},null,2));
}catch(e){console.error(e.message);process.exitCode=1;}finally{conn.end()}}).on('error',e=>{console.error(e.message);process.exitCode=1}).connect({host:'165.154.40.91',username:'ubuntu',password,readyTimeout:20000});
