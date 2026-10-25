const fs=require('fs'),path=require('path'),crypto=require('crypto');
const base=__dirname,mode=process.argv[2];
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const roots={frontend:'/opt/nst/app/frontend',backend:'/opt/feedengine/app/feed-engine-backend',keeper:'/home/ubuntu/nst-initial-feed-keeper'};
function target(relative){
 const parts=relative.split('/'),root=roots[parts.shift()];if(!root||parts.includes('..'))throw Error('Invalid target');
 const file=path.join(root,...parts);
 let parent=path.dirname(file);while(!fs.existsSync(parent))parent=path.dirname(parent);
 const real=fs.realpathSync(parent),realRoot=fs.realpathSync(root);
 if(real!==realRoot&&!real.startsWith(realRoot+'/'))throw Error('Escaped root');
 if(fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())throw Error('Symlink target');return file;
}
if(mode==='prepare'){
 if(fs.existsSync(path.join(base,'backup-manifest.json')))throw Error('Backup exists; inspect release before repeating');
 for(const item of read(path.join(base,'baseline-expectations.json'))){
  const file=target(item.path);if(!fs.existsSync(file)||hash(file)!==item.sha256)throw Error('Remote source drift: '+item.path);
 }
 const files=read(path.join(base,'manifest.json')),records=[];
 for(const item of files){
  const staged=path.join(base,'package',item.path);if(hash(staged)!==item.sha256)throw Error('Package hash mismatch');
  const dest=target(item.path),existed=fs.existsSync(dest),backup=path.join(base,'backup',item.path);
  if(existed){fs.mkdirSync(path.dirname(backup),{recursive:true});fs.copyFileSync(dest,backup);}
  records.push({...item,target:dest,existed,before:existed?hash(backup):null});
 }
 fs.writeFileSync(path.join(base,'backup-manifest.json'),JSON.stringify(records,null,2));
 console.log('PREPARED_BACKUP files='+records.length);
}else if(mode==='apply'){
 const records=read(path.join(base,'backup-manifest.json'));
 for(const item of records){const exists=fs.existsSync(item.target);if(exists!==item.existed||(exists&&hash(item.target)!==item.before))throw Error('Concurrent remote edit: '+item.path);}
 for(const item of records){
  target(item.path);fs.mkdirSync(path.dirname(item.target),{recursive:true});
  const temp=item.target+'.two-windows-next';fs.copyFileSync(path.join(base,'package',item.path),temp);fs.renameSync(temp,item.target);
  if(hash(item.target)!==item.sha256)throw Error('Installed hash mismatch');
 }
 fs.writeFileSync(path.join(base,'installed.json'),JSON.stringify({at:new Date().toISOString(),files:records.length}));
 console.log('INSTALLED_HASHES_VERIFIED files='+records.length);
}else if(mode==='rollback-rehearse'){
 const records=read(path.join(base,'backup-manifest.json'));let restored=0;
 for(const item of records){
  const dest=path.join(base,'rollback-rehearsal',item.path);fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(base,'package',item.path),dest);
  if(item.existed){fs.copyFileSync(path.join(base,'backup',item.path),dest);if(hash(dest)!==item.before)throw Error('Rollback mismatch');}
  else fs.unlinkSync(dest);
  restored++;
 }console.log('ROLLBACK_REHEARSAL_OK files='+restored);
}else if(mode==='rollback'){
 const records=read(path.join(base,'backup-manifest.json'));
 for(const item of records){target(item.path);if(!fs.existsSync(item.target)||hash(item.target)!==item.sha256)throw Error('Concurrent edit; rollback stopped');}
 for(const item of records){if(item.existed)fs.copyFileSync(path.join(base,'backup',item.path),item.target);else fs.unlinkSync(item.target);}
 console.log('ROLLED_BACK; restart feedengine-backend and nst-initial-feed-keeper');
}else throw Error('Expected prepare/apply/rollback-rehearse/rollback');
