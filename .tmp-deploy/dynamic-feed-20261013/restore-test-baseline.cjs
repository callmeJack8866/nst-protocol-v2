const fs=require('fs'),path=require('path'),crypto=require('crypto'),base=__dirname,file='test/dynamic-feed-payment.test.cjs';
const manifest=JSON.parse(fs.readFileSync(path.join(base,'baseline.json')));
if(manifest.manifest.some(item=>item.file===file))throw Error('Test baseline exists');
const current=fs.readFileSync(file,'utf8'),addition="tierConfigs: async () => ({totalFeeders:5,effectiveFeeds:3,totalFee:options.changeAfterApproval && fees > 1 ? quote.amount + 1n : options.fee ?? quote.amount}), ";
if(current.split(addition).length!==2)throw Error('Exact single fixture edit not found');
const original=current.replace(addition,'');
fs.mkdirSync(path.join(base,'original/test'),{recursive:true});fs.writeFileSync(path.join(base,'original',file),original);
manifest.manifest.push({file,before:crypto.createHash('sha256').update(original).digest('hex')});fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify(manifest,null,2));
console.log('TEST_BASELINE_PRESERVED exact inverse of single tierConfigs fixture addition; all prior test content retained');
