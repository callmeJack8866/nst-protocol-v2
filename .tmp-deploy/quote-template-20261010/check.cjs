const fs=require('fs'),path=require('path'),cp=require('child_process');
const label=process.argv[2],command=process.argv[3],args=process.argv.slice(4),root=path.resolve(__dirname,'../..');
if(['baseline','files','release'].includes(label))throw Error('Reserved artifact name');
const result=cp.spawnSync(command,args,{cwd:root,encoding:'utf8',maxBuffer:20*1024*1024});
const record={label,command,args,cwd:root,sourcePrefix:process.env.QUOTE_SOURCE_PREFIX||'',stdout:result.stdout||'',stderr:result.stderr||'',exit:result.status,error:result.error?.message};
fs.writeFileSync(path.join(__dirname,label+'.json'),JSON.stringify(record,null,2));process.stdout.write(record.stdout);process.stderr.write(record.stderr);console.log('RECORDED_EXIT',label,record.exit);process.exitCode=result.status??1;
