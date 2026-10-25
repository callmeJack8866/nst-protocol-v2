import { ethers, upgrades, artifacts, network } from 'hardhat';
import fs from 'node:fs';
import path from 'node:path';
const base=__dirname, recordFile=path.join(base,'chain-release.json');
const mode=process.env.SELLER_RELEASE_MODE||'validate';
const proxy='0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b';
const addresses={config:'0x680F9a83e9BD7DD395c64BB486aBAF4521DcCf7D',orderBook:'0x1ce19539D591D8D9Ab543b3A838d8771B21fDE2D',vaultManager:'0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223',usdt:'0x6ae0833E637D1d99F3FCB6204860386f6a6713C0'};
async function main(){
 if(network.name!=='bscTestnet'||(await ethers.provider.getNetwork()).chainId!==97n)throw Error('Expected BSC Testnet 97');
 const [signer]=await ethers.getSigners(),instance=await ethers.getContractAt('SellerOrderModule',proxy);
 const impl=await upgrades.erc1967.getImplementationAddress(proxy),runtime=await ethers.provider.getCode(impl);
 const refs:Record<string,string>={};
 for(const key of Object.keys(addresses)){refs[key]=await instance[key]();if(refs[key].toLowerCase()!==(addresses as any)[key].toLowerCase())throw Error('Dependency mismatch '+key);}
 if(!await instance.hasRole(ethers.ZeroHash,signer.address))throw Error('Configured signer has no module upgrade role');
 const core=await ethers.getContractAt('OptionsCore','0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB');
 if((await core.sellerOrderModule()).toLowerCase()!==proxy.toLowerCase())throw Error('Core module binding mismatch');
 const codeHash=ethers.keccak256(runtime);
 const normalized=(code:string,address:string)=>code.toLowerCase().replaceAll(address.toLowerCase().slice(2),'0'.repeat(40));
 const baseline=JSON.parse(fs.readFileSync(path.join(base,'original/SellerOrderModule.artifact.json'),'utf8'));
 const artifact=await artifacts.readArtifact('SellerOrderModule');
 let record=fs.existsSync(recordFile)?JSON.parse(fs.readFileSync(recordFile,'utf8')):null;
 if(!record){
  if(normalized(runtime,impl)!==baseline.deployedBytecode.toLowerCase())throw Error('Live implementation does not match archived baseline');
  record={before:{chainId:97,proxy,implementation:impl,codeHash,refs,signer:signer.address},candidateBytecodeHash:ethers.keccak256(artifact.bytecode)};
  fs.writeFileSync(recordFile,JSON.stringify(record,null,2));
 }
 if(mode==='rollback-check'||mode==='rollback'){
  const expected=record.after?.implementation||record.before.implementation;
  if(impl.toLowerCase()!==expected.toLowerCase())throw Error('Live implementation changed');
  if(ethers.keccak256(await ethers.provider.getCode(record.before.implementation))!==record.before.codeHash)throw Error('Original implementation changed');
  await instance.upgradeTo.staticCall(record.before.implementation);
  if(mode==='rollback'){
   if(!record.after)throw Error('No upgrade from this task to rollback');
   const receipt=await(await instance.upgradeTo(record.before.implementation)).wait();
   if(receipt?.status!==1||await upgrades.erc1967.getImplementationAddress(proxy)!==record.before.implementation)throw Error('Rollback failed');
   console.log('CHAIN_ROLLBACK_VERIFIED '+receipt.hash);
  }else console.log('CHAIN_ROLLBACK_PREFLIGHT_OK no transaction sent');
  return;
 }
 if(impl!==record.before.implementation||codeHash!==record.before.codeHash)throw Error('Live implementation changed before release');
 if(record.candidateBytecodeHash!==ethers.keccak256(artifact.bytecode))throw Error('Candidate changed');
 const factory=await ethers.getContractFactory('SellerOrderModule');
 if((artifact.deployedBytecode.length-2)/2>24576)throw Error('EIP170 size exceeded');
 await upgrades.validateUpgrade(proxy,factory,{kind:'uups'});
 console.log('SELLER_STORAGE_LAYOUT_VALIDATED proxy='+proxy+' baseline='+impl+' candidateBytes='+(artifact.deployedBytecode.length-2)/2);
 if(mode==='validate')return;
 if(mode!=='deploy')throw Error('Unknown mode');
 const upgraded=await upgrades.upgradeProxy(proxy,factory,{kind:'uups'});
 await upgraded.waitForDeployment();
 const next=await upgrades.erc1967.getImplementationAddress(proxy);
 const nextRuntime=await ethers.provider.getCode(next);
 if(next===impl||normalized(nextRuntime,next)!==artifact.deployedBytecode.toLowerCase())throw Error('Upgrade runtime mismatch');
 for(const key of Object.keys(refs))if(await instance[key]()!==refs[key])throw Error('Dependency changed '+key);
 const events=await instance.queryFilter(instance.filters.Upgraded(next),Math.max(0,await ethers.provider.getBlockNumber()-50));
 const receipt=events.length?await ethers.provider.getTransactionReceipt(events[events.length-1].transactionHash):null;
 if(receipt?.status!==1||receipt.from.toLowerCase()!==signer.address.toLowerCase())throw Error('Upgrade receipt not verified; reconcile before resending');
 record.after={implementation:next,txHash:receipt.hash,blockNumber:receipt.blockNumber,codeHash:ethers.keccak256(nextRuntime),status:receipt.status};
 fs.writeFileSync(recordFile,JSON.stringify(record,null,2));console.log('SELLER_CHAIN_UPGRADE_VERIFIED '+JSON.stringify(record.after));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
