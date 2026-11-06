const fs=require('fs'),path=require('path'),root=path.resolve(__dirname,'../../..'),out=path.resolve(__dirname,'../src/generated');
const files={core:'core/OptionsCore.sol/OptionsCore',settlement:'core/OptionsSettlement.sol/OptionsSettlement',feed:'feed/FeedProtocol.sol/FeedProtocol',volume:'feed/VolumeBasedFeed.sol/VolumeBasedFeed',risk:'readers/MarginRiskReader.sol/MarginRiskReader',book:'storage/OrderBook.sol/OrderBook'};
if(!fs.existsSync(path.join(root,'artifacts/contracts'))){
  const bundled=JSON.parse(fs.readFileSync(path.join(out,'abi.json'),'utf8'));
  for(const name of Object.keys(files))if(!Array.isArray(bundled[name])||!bundled[name].length||bundled[name].some(x=>x.type!=='event'&&!(x.type==='function'&&['view','pure'].includes(x.stateMutability))))throw Error('INVALID_BUNDLED_READ_ONLY_ABI');
  console.log('BUNDLED_READ_ONLY_ABI_VERIFIED noWriteFunctions=true');return;
}
const data={};for(const[name,file]of Object.entries(files)){const artifact=JSON.parse(fs.readFileSync(path.join(root,'artifacts/contracts',file+'.json')));data[name]=artifact.abi.filter(x=>x.type==='event'||x.type==='function'&&['view','pure'].includes(x.stateMutability));}
// Compatibility capability probe; old implementations revert instead of inventing a deadline.
if(!data.core.some(x=>x.name==='getInitialWindowDeadlines'))data.core.push({type:'function',name:'getInitialWindowDeadlines',stateMutability:'view',inputs:[{name:'orderId',type:'uint256'}],outputs:[{name:'feedDeadline',type:'uint256'},{name:'confirmationDeadline',type:'uint256'}]});
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'abi.json'),JSON.stringify(data));console.log('READ_ONLY_ABI_SYNCED noWriteFunctions=true');
