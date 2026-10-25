const fs=require('fs'),path=require('path');
const {Client}=require('./tools/node_modules/ssh2');
const lines=fs.readFileSync('contracts/临时服务器.md','utf8').split(/\r?\n/).map(s=>s.trim());
const password=lines[lines.indexOf('密码')+1];
if(!password || lines.indexOf('密码')<0)throw Error('Missing credential');
const command="set -e; ls -ld /opt/nst/app/frontend /opt/feedengine/app/feed-engine-backend/dist /home/ubuntu/nst-initial-feed-keeper; ls /opt/nst/app/frontend; find /home/ubuntu/nst-initial-feed-keeper -maxdepth 2 -type f -not -path '*/node_modules/*' -not -name '.env'; cat /home/ubuntu/nst-initial-feed-keeper/runInitialFeedKeeper.js /home/ubuntu/nst-initial-feed-keeper/package.json; stat -c '%U %G %a %n' /opt/nst/app/frontend /opt/feedengine/app/feed-engine-backend; curl -sS http://127.0.0.1:3001/health";
const conn=new Client();conn.on('ready',()=>conn.exec(command,(error,stream)=>{
 if(error)throw error;let output='';stream.on('data',d=>output+=d);stream.stderr.on('data',d=>output+=d);
 stream.on('close',code=>{output=output.replaceAll(password,'***');fs.writeFileSync(path.join(__dirname,'server-layout.json'),JSON.stringify({code,output},null,2));console.log(output);conn.end();process.exitCode=code;});
})).on('error',e=>{console.error(e.message);process.exitCode=1;}).connect({host:'165.154.40.91',username:'ubuntu',password,readyTimeout:20000});
