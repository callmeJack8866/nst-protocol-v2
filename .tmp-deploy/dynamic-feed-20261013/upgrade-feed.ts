import {ethers,upgrades} from 'hardhat';
import fs from 'fs';
import path from 'path';
const base=__dirname,proxy='0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498';
async function main(){
 if(Number((await ethers.provider.getNetwork()).chainId)!==97)throw Error('Only BSC Testnet');
 const [signer]=await ethers.getSigners(),feed=await ethers.getContractAt('FeedProtocol',proxy),factory=await ethers.getContractFactory('FeedProtocol');
 const artifact=JSON.parse(fs.readFileSync(path.join(base,'chain-artifacts/chain/contracts/feed/FeedProtocol.sol/FeedProtocol.json'),'utf8'));
 const size=(artifact.deployedBytecode.length-2)/2;if(size>24576)throw Error('Implementation bytecode exceeds 24576');
 if(!await feed.hasRole(ethers.ZeroHash,signer.address))throw Error('Signer lacks admin role');
 const oldImplementation=await upgrades.erc1967.getImplementationAddress(proxy),before=[];
 for(let tier=0;tier<3;tier++)before.push((await feed.tierConfigs(tier)).map(String));
 await upgrades.validateUpgrade(proxy,factory,{kind:'uups'});
 await ethers.provider.call({data:'0x5f5ff3'}); // Testnet PUSH0 support, no transaction.
 const record={chainId:97,proxy,signer:signer.address,oldImplementation,before,nextRequestId:String(await feed.nextRequestId()),codeSize:size,storageLayoutValidated:true,prepared:false};
 fs.writeFileSync(path.join(base,'chain-preflight.json'),JSON.stringify(record,null,2));
 console.log('FEED_UPGRADE_PREFLIGHT_OK size='+size+' layout=true chain=97 old='+oldImplementation);
 if(process.env.NST_DYNAMIC_UPGRADE!=='true')return;
 if(fs.existsSync(path.join(base,'chain-release.json')))throw Error('Upgrade record exists; inspect before retry');
 fs.copyFileSync(path.resolve('.openzeppelin/bsc-testnet.json'),path.join(base,'original-openzeppelin-bsc-testnet.json'));
 const upgraded=await upgrades.upgradeProxy(proxy,factory,{kind:'uups',call:{fn:'setTierConfig',args:[3,1,1,ethers.parseEther('0.1'),ethers.parseEther('0.9'),ethers.parseEther('1')]}});
 const tx=(upgraded as any).deployTransaction || upgraded.deploymentTransaction();if(!tx)throw Error('Upgrade transaction not returned; audit chain before retry');fs.writeFileSync(path.join(base,'chain-release.json'),JSON.stringify({...record,txHash:tx.hash,verified:false},null,2));
 await upgraded.waitForDeployment();const receipt=tx?await tx.wait():null;
 const implementation=await upgrades.erc1967.getImplementationAddress(proxy),after=[];
 for(let tier=0;tier<3;tier++)after.push((await feed.tierConfigs(tier)).map(String));if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Existing tier config changed');
 const test=(await feed.tierConfigs(3)).map(String);if(test[0]!=='1'||test[1]!=='1'||test[4]!==ethers.parseEther('1').toString())throw Error('Test tier mismatch');
 const code=await ethers.provider.getCode(implementation);
 const result={...record,implementation,implementationCodeHash:ethers.keccak256(code),txHash:tx?.hash,blockNumber:receipt?.blockNumber,receiptStatus:receipt?.status,testTier:test,oldTiersUnchanged:true,verified:true,userOrderBroadcast:false};
 fs.writeFileSync(path.join(base,'chain-release.json'),JSON.stringify(result,null,2));console.log('FEED_TEST_TIER_UPGRADED '+implementation+' fee=1 USDT tier=3 oldTiersUnchanged=true tx='+tx?.hash);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
