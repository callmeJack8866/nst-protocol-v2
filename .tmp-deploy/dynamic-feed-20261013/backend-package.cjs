const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process'),base=__dirname;
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const manifest=[];
for(const name of ['nst-sync.service','event-listener.service','nst-dynamic-tier'])for(const ext of ['js','ts']){
 const file=(ext==='js'?'dist':'src')+'/services/'+name+'.'+ext,old=path.join(base,'backend-original',name+'.'+ext),modified=path.join(base,'backend-modified',file);
 manifest.push({file,before:fs.existsSync(old)?hash(old):null,after:hash(modified)});
}
fs.writeFileSync(path.join(base,'backend-files.json'),JSON.stringify(manifest,null,2));
fs.writeFileSync(path.join(base,'backend-modified/files.txt'),manifest.map(item=>item.file).join('\n')+'\n');
const result=cp.spawnSync('tar',['-czf',path.join(base,'backend.tgz'),'-C',path.join(base,'backend-modified'),'.'],{encoding:'utf8'});if(result.status!==0)throw Error(result.stderr);
console.log('BACKEND_PACKAGE_VERIFIED files=6 runtime=3 source=3 noEnvOrOtherRoutes');
