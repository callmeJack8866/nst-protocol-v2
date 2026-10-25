const fs=require('fs'),path=require('path');
const {Client}=require('./tools/node_modules/ssh2');
const lines=fs.readFileSync('contracts/临时服务器.md','utf8').split(/\r?\n/).map(s=>s.trim());
const password=lines[lines.indexOf('密码')+1];
if(!password || lines.indexOf('密码')<0)throw Error('Missing server credential');
const conn=new Client();
conn.on('ready',()=>conn.exec("date -u; pm2 list; ls -ld /opt/nst/app/frontend /opt/feedengine/app/feed-engine-backend /home/ubuntu/nst-initial-feed-keeper; curl -sS -o /dev/null -w 'web=%{http_code}\\n' http://127.0.0.1/; curl -sS -o /dev/null -w 'nst=%{http_code}\\n' http://127.0.0.1/nst/",(err,stream)=>{
 if(err)throw err;let out='';stream.on('data',d=>out+=d);stream.stderr.on('data',d=>out+=d);
 stream.on('close',code=>{fs.writeFileSync(path.join(__dirname,'server-readonly.json'),JSON.stringify({code,output:out.replaceAll(password,'***')},null,2));console.log(out.replaceAll(password,'***'));conn.end();process.exitCode=code;});
})).on('error',e=>{console.error(e.message);process.exitCode=1;}).connect({host:'165.154.40.91',username:'ubuntu',password,readyTimeout:20000});
