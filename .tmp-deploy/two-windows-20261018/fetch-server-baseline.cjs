const fs=require('fs'),path=require('path');
const {Client}=require('./tools/node_modules/ssh2');
const lines=fs.readFileSync('contracts/临时服务器.md','utf8').split(/\r?\n/).map(s=>s.trim());const password=lines[lines.indexOf('密码')+1];
if(!password||lines.indexOf('密码')<0)throw Error('Missing credential');
const conn=new Client();conn.on('ready',()=>conn.sftp(async(error,sftp)=>{try{
 if(error)throw error;const dir=path.join(__dirname,'remote-original');fs.mkdirSync(dir,{recursive:true});
 for(const name of ['nst-sync.service','event-listener.service'])for(const [folder,ext]of [['src','ts'],['dist','js']]){
  await new Promise((resolve,reject)=>sftp.fastGet(`/opt/feedengine/app/feed-engine-backend/${folder}/services/${name}.${ext}`,path.join(dir,`${name}.${ext}`),e=>e?reject(e):resolve()));
  console.log('FETCHED '+name+'.'+ext);
 }
 await new Promise((resolve,reject)=>sftp.fastGet('/opt/feedengine/app/feed-engine-backend/src/services/nst-dynamic-tier.ts',path.join(dir,'nst-dynamic-tier.ts'),e=>e?reject(e):resolve()));
}catch(e){console.error(e.message);process.exitCode=1}finally{conn.end()}})).on('error',e=>{console.error(e.message);process.exitCode=1}).connect({host:'165.154.40.91',username:'ubuntu',password,readyTimeout:20000});
