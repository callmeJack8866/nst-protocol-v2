#!/bin/bash
set -eu
cd /opt/nst-alerts/current
runuser -u nstalerts -- /usr/bin/node --dns-result-order=ipv4first -e 'const c=require("./dist/config").loadConfig();(async()=>{const u=new URL(c.chain.rpc);console.log(JSON.stringify({rpcHost:u.hostname,rpcPort:u.port||"443"}));try{const r=await fetch(c.chain.rpc,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_blockNumber",params:[]}),signal:AbortSignal.timeout(8000)});const x=await r.json();console.log(JSON.stringify({http:r.status,block:x.result,errorCode:x.error?.code}));}catch(e){console.log(JSON.stringify({error:e.code||e.name,cause:e.cause?.code}));}})()'
