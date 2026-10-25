const cp=require('child_process'),fs=require('fs'),path=require('path');
const remote=path.resolve(__dirname,'../funding-ledger-20261003/remote.cjs');
const code='const fs=require("fs");console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8")).map(x=>({name:x.name,cwd:x.pm2_env.pm_cwd,script:x.pm2_env.pm_exec_path,pid:x.pid,restarts:x.pm2_env.restart_time,status:x.pm2_env.status}))))';
const command="pm2 jlist | node -e '"+code+"'";
const result=cp.spawnSync(process.execPath,[remote,command],{encoding:'utf8'});
fs.writeFileSync(path.join(__dirname,'services-before.json'),JSON.stringify({command,stdout:result.stdout,stderr:result.stderr,exit:result.status},null,2));process.stdout.write(result.stdout);process.stderr.write(result.stderr);process.exitCode=result.status;
