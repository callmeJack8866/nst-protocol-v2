const fs=require('fs'),path=require('path'),cp=require('child_process'),label=process.argv[2],command=process.argv[3],args=process.argv.slice(4),root=path.resolve(__dirname,'../..');
if(['baseline','files','verification'].includes(label))throw Error('Reserved evidence name');
const result=cp.spawnSync(command,args,{cwd:root,encoding:'utf8',maxBuffer:20e6});
const record={command,args,cwd:root,inputs:{CANCELLATION_SOURCE_PREFIX:process.env.CANCELLATION_SOURCE_PREFIX||''},stdout:result.stdout||'',stderr:result.stderr||'',exit:result.status};fs.writeFileSync(path.join(__dirname,label+'.json'),JSON.stringify(record,null,2));process.stdout.write(record.stdout);process.stderr.write(record.stderr);process.exitCode=record.exit??1;
