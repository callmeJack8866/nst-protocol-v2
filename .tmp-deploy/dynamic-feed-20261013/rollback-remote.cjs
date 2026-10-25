const fs=require('fs'),path=require('path'),cp=require('child_process'),base=__dirname,root=path.resolve(base,'../..');
const remote=path.join(root,'.tmp-deploy/funding-ledger-20261003/remote.cjs'),web=JSON.parse(fs.readFileSync(path.join(base,'release.json'))),backend=JSON.parse(fs.readFileSync(path.join(base,'backend-release.json'))),records=[];
const apply=process.argv.includes('--apply');
function run(args){const r=cp.spawnSync(process.execPath,[remote,...args],{cwd:root,encoding:'utf8',maxBuffer:5e6});records.push({command:process.execPath,args:[remote,...args],stdout:r.stdout,stderr:r.stderr,exit:r.status});fs.writeFileSync(path.join(base,apply?'remote-rollback-apply.json':'remote-rollback-preflight.json'),JSON.stringify(records,null,2));process.stdout.write(r.stdout||'');if(r.status!==0)throw Error(r.stderr||'Remote rollback failed');}
if(!web.verified||!backend.verified)throw Error('Unverified release');
if(!/^\/opt\/nst\/app\/frontend\.backup-\d{8}-\d{6}$/.test(web.backup)||!/^\/opt\/feedengine\/backups\/nst-dynamic-20261013-\d+$/.test(backend.backup))throw Error('Backup path mismatch');
run(['--upload',path.join(base,'backend-files.json'),'/tmp/nst-dynamic-rollback-backend.json']);
run(['--upload',path.join(base,'remote-rollback.sh'),'/tmp/nst-dynamic-rollback-20261013.sh']);
run(['--sudo','bash /tmp/nst-dynamic-rollback-20261013.sh '+web.backup+' '+backend.backup+' '+(apply?'--apply':'--verify')]);
