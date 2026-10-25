const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const a = require(path.join(root, 'deployed-addresses.bscTestnet.uups.json'));
const artifacts = { core:'core/OptionsCore',settlement:'core/OptionsSettlementExerciseV2',vault:'vault/VaultManagerV2',feed:'feed/FeedProtocol',volume:'feed/VolumeBasedFeed',token:'mocks/MockERC20' };
const abi = Object.fromEntries(Object.entries(artifacts).map(([key,name]) => {
 const file = path.join(root,'artifacts/contracts',name+'.sol',name.split('/').at(-1)+'.json');
 return [key,require(file).abi.filter(x=>x.type==='event'||x.name==='getOrder')];
}));
const definition = { chainId:97, addresses:{core:a.OptionsCore,settlement:a.OptionsSettlement,vault:a.VaultManager,token:a.USDT,feed:a.FeedProtocol,volume:a.VolumeBasedFeed}, abi };
const out=path.join(__dirname,'backend/src/services/nst-funding-abi.json');
fs.writeFileSync(out,JSON.stringify(definition,null,2)+'\n');
console.log('ABI_GENERATED: chain=97 manifest addresses and complete deployed getOrder tuple');
