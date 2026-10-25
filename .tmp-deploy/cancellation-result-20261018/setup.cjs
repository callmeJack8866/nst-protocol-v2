const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..'),base=__dirname;
if(fs.existsSync(path.join(base,'baseline.json')))throw Error('Existing baseline; resume it');
const files=['frontend/src/pages/MyOrders.tsx','frontend/src/services/cancellationResult.ts','frontend/src/components/CancellationResultCard.tsx','test/cancellation-result.test.cjs'];
const manifest=files.map(file=>{const target=path.join(root,file);if(!fs.existsSync(target))return{file,before:null};const bytes=fs.readFileSync(target),copy=path.join(base,'original',file);fs.mkdirSync(path.dirname(copy),{recursive:true});fs.writeFileSync(copy,bytes);return{file,before:crypto.createHash('sha256').update(bytes).digest('hex')};});
fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify({manifest,scope:'Cancellation result display only; no contract economics, backend or deployment changes'},null,2));
console.log('CANCELLATION_BASELINE_PRESERVED files='+manifest.length+' dirtySourcePreserved=true');
