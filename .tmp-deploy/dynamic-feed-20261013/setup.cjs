const fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const base=__dirname,root=path.resolve(base,'../..'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const files=['contracts/libraries/NSTTypes.sol','contracts/feed/FeedProtocol.sol','frontend/src/pages/MyOrders.tsx','frontend/src/constants/orderStatus.ts','frontend/src/utils/dynamicFeedPayment.ts','frontend/src/components/DynamicFeedPaymentDetails.tsx','frontend/src/components/DynamicFeedConfirmation.tsx','frontend/src/utils/initialFeedHistory.ts','test/dynamic-feed-enhancements.test.cjs','test/FeedTestTier.test.ts'];
async function main(){
 if(fs.existsSync(path.join(base,'baseline.json')))throw Error('Baseline exists');
 const page=await fetch('http://165.154.40.91/nst/');const html=await page.text(),entry=html.match(/src="([^"]+\.js)"/)?.[1];
 if(entry!=='/nst/assets/index-BSekCspd.js')throw Error('Live entry changed; inspect before staging');
 const bytes=Buffer.from(await(await fetch('http://165.154.40.91'+entry)).arrayBuffer());if(hash(bytes)!=='e1afded4ed8a642aad2429d3479d4bea90df23698543a9edabfea5f3f8cfd4b4')throw Error('Live asset drift');
 const manifest=files.map(file=>{const source=path.join(root,file),target=path.join(base,'original',file);if(!fs.existsSync(source))return{file,before:null};fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);return{file,before:hash(fs.readFileSync(target))};});
 fs.cpSync(path.join(root,'.tmp-deploy/quote-template-20261010/stage'),path.join(base,'stage'),{recursive:true,dereference:false,filter:p=>!p.includes('node_modules')&&!p.includes(path.sep+'dist')});
 fs.symlinkSync(path.join(root,'frontend/node_modules'),path.join(base,'stage/frontend/node_modules'),'junction');
 fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify({manifest,website:{entry,sha256:hash(bytes)}},null,2));console.log('BASELINE_PRESERVED '+entry+' files='+manifest.length);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
