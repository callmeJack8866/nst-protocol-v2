const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..'),base=__dirname;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const files=['frontend/src/pages/MyOrders.tsx','frontend/src/components/QuoteConditionRow.tsx','frontend/src/components/quoteConditions.css',
 'frontend/src/components/QuoteOrderHeading.tsx','test/quote-condition-design.test.cjs','test/quote-collapse.test.cjs','test/quote-template.test.cjs','design-qa.md'];
async function main(){
 if(fs.existsSync(path.join(base,'baseline.json')))throw Error('Baseline already preserved');
 const prior=JSON.parse(fs.readFileSync(path.join(root,'.tmp-deploy/seller-create-20261010/release.json')));
 const page=await fetch('http://165.154.40.91/nst/?check=quote-template-20261010',{signal:AbortSignal.timeout(15000)});
 const entry=(await page.text()).match(/src="([^"]+\.js)"/)?.[1];if(!page.ok||entry!==prior.entry)throw Error('Website entry changed');
 const response=await fetch('http://165.154.40.91'+entry,{signal:AbortSignal.timeout(15000)}), bytes=Buffer.from(await response.arrayBuffer());
 if(!response.ok||hash(bytes)!==prior.assets.find(x=>x.name===path.basename(entry)).sha256)throw Error('Website hash changed');
 const manifest=files.map(file=>{const source=path.join(root,file),target=path.join(base,'original',file);
  if(!fs.existsSync(source))return {file,before:null};fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);return {file,before:hash(fs.readFileSync(target))};});
 fs.cpSync(path.join(root,'.tmp-deploy/seller-create-20261010/stage'),path.join(base,'stage'),{recursive:true,dereference:false,filter:p=>!p.includes('node_modules')&&!p.includes(path.sep+'dist')});
 fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(base,'stage/frontend/node_modules'),'junction');
 fs.mkdirSync(path.join(base,'references'),{recursive:true});
 for(const [name,file]of [['buyer.png','C:/Users/MT/AppData/Local/Temp/codex-clipboard-8a5d3d1d-789b-4b11-b063-a20cf7618b2f.png'],['seller.png','C:/Users/MT/AppData/Local/Temp/codex-clipboard-f33385ca-7608-4722-91bc-d6f966298bc5.png'],['current.png','C:/Users/MT/AppData/Local/Temp/codex-clipboard-b7d2ec84-7e85-4868-a21e-cb864d66bb4a.png']])fs.copyFileSync(file,path.join(base,'references',name));
 fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify({manifest,website:{entry,sha256:hash(bytes)},references:['buyer.png','seller.png','current.png']},null,2));
 console.log('QUOTE_TEMPLATE_BASELINE_PRESERVED',entry,'originals='+manifest.length);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
