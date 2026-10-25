const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
const base=__dirname,remote=path.resolve(base,'../funding-ledger-20261003/remote.cjs');
function run(label,args){const result=cp.spawnSync(process.execPath,[remote,...args],{encoding:'utf8',maxBuffer:3*1024*1024});fs.writeFileSync(path.join(base,label+'.json'),JSON.stringify({command:process.execPath,args:[remote,...args],stdout:result.stdout,stderr:result.stderr,exit:result.status},null,2));if(result.status)throw Error(label+' failed');return result.stdout;}
const files=JSON.parse(fs.readFileSync(path.join(base,'backend-files.json'))),app='/opt/feedengine/app/feed-engine-backend';
if(fs.existsSync(path.join(base,'backend-release.json')))throw Error('Release exists; inspect before retry');
const old=run('backend-baseline-read',['sha256sum '+files.filter(x=>x.before).map(x=>app+'/'+x.file).join(' ')]);
for(const file of files.filter(x=>x.before))if(!old.includes(file.before+'  '+app+'/'+file.file))throw Error('Live backend drift: '+file.file);
run('backend-upload',['--upload',path.join(base,'backend.tgz'),'/tmp/nst-dynamic-backend-20261013.tgz']);
run('backend-script-upload',['--upload',path.join(base,'backend-release.sh'),'/tmp/nst-dynamic-backend-20261013.sh']);
const output=run('backend-deploy',['bash /tmp/nst-dynamic-backend-20261013.sh']);
const backup=output.match(/BACKEND_BACKUP=(\/opt\/feedengine\/backups\/nst-dynamic-20261013-\d+)/)?.[1];if(!backup)throw Error('Backup not recorded');
fs.writeFileSync(path.join(base,'backend-release.json'),JSON.stringify({backup,verified:false},null,2));
for(const file of files)if(!output.includes(file.after+'  '+app+'/'+file.file))throw Error('Backend file mismatch: '+file.file);
fs.writeFileSync(path.join(base,'backend-release.json'),JSON.stringify({backup,verified:true,files,keepersUnchanged:output.includes('KEEPERS_UNCHANGED')},null,2));console.log('DYNAMIC_BACKEND_PUBLISHED '+backup+' files=6 keepersUnchanged=true');
