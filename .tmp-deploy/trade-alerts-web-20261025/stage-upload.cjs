const fs=require('node:fs'),path=require('node:path');const https=path.resolve(__dirname,'../https-ip-20261025');
fs.copyFileSync(path.join(__dirname,'frontend-alerts.tgz'),path.join(https,'frontend-alerts.tgz'));
const files=JSON.parse(fs.readFileSync(path.join(__dirname,'candidate-files.json'),'utf8')).files;
fs.writeFileSync(path.join(https,'frontend-alerts.sha256'),files.map(f=>f.sha256+'  '+f.file).join('\n')+'\n');
console.log('SCOPED_UPLOAD_STAGED files='+files.length);
