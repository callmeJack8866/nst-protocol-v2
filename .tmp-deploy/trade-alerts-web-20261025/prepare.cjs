const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),source=path.join(root,'frontend');const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const old=JSON.parse(fs.readFileSync(path.join(root,'.tmp-deploy/trade-alerts-20261025/files.json'),'utf8')).manifest.filter(x=>x.file.startsWith('frontend/'));
const files=[];for(const f of old){assert.equal(hash(fs.readFileSync(path.join(root,f.file))),f.after,'post-acceptance source drift '+f.file);files.push(f);}
const baseline=path.join(__dirname,'baseline-frontend'),candidate=path.join(__dirname,'candidate-frontend');assert.ok(!fs.existsSync(baseline)&&!fs.existsSync(candidate));
for(const dir of [baseline,candidate]){fs.cpSync(source,dir,{recursive:true,filter:p=>!['node_modules','dist','.git'].includes(path.basename(p))&&!p.endsWith('.tsbuildinfo')});fs.symlinkSync(path.join(source,'node_modules'),path.join(dir,'node_modules'),'junction');}
for(const f of old){const rel=f.file.slice('frontend/'.length),dest=path.join(baseline,rel);if(f.before){const from=path.join(root,'.tmp-deploy/trade-alerts-20261025/original',f.file);assert.equal(hash(fs.readFileSync(from)),f.before);fs.copyFileSync(from,dest);}else if(fs.existsSync(dest))fs.unlinkSync(dest);}
fs.writeFileSync(path.join(__dirname,'source-scope.json'),JSON.stringify({scope:'Only accepted trade-alerts frontend integration',files,baseline,candidate,unrelatedFilesIdentical:true},null,2));
console.log('SCOPED_SOURCE_PREPARED files='+files.length+' accepted manifest hashes exact; unrelated frontend source identical');
