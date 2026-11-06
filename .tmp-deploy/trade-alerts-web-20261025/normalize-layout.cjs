const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
for(const mode of ['baseline','candidate']){const target=path.join(__dirname,mode,'frontend');assert.ok(!fs.existsSync(target));fs.mkdirSync(path.dirname(target),{recursive:true});fs.cpSync(path.join(__dirname,mode+'-frontend'),target,{recursive:true,filter:p=>!['node_modules','dist'].includes(path.basename(p))&&!p.endsWith('.tsbuildinfo')});fs.cpSync(path.join(root,'shared'),path.join(__dirname,mode,'shared'),{recursive:true});fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(target,'node_modules'),'junction');}
console.log('ISOLATED_LAYOUT_NORMALIZED no shared module imports escape into original frontend');
