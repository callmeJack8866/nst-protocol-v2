const fs=require('fs'),path=require('path'),crypto=require('crypto'),base=__dirname,root=path.resolve(base,'../..');
const file='frontend/src/components/OrderDetailModal.tsx',record=JSON.parse(fs.readFileSync(path.join(base,'baseline.json')));
if(record.manifest.some(x=>x.file===file))throw Error('Terms baseline already preserved');
const bytes=fs.readFileSync(path.join(root,file)),target=path.join(base,'original',file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);
record.manifest.push({file,before:crypto.createHash('sha256').update(bytes).digest('hex')});fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify(record,null,2));console.log('TERMS_BASELINE_PRESERVED: optional readonly snapshot mode only');
