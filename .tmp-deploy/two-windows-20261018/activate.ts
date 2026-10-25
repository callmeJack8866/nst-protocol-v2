import {ethers,upgrades} from 'hardhat';
import fs from 'node:fs';
import path from 'node:path';
async function main(){
 if((await ethers.provider.getNetwork()).chainId!==97n)throw Error('Expected BSC Testnet');
 const file=path.join(__dirname,'chain-release.json'),record=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!record.existingOrdersAndVaultUnchanged||record.steps.some((s:any)=>!s.upgraded))throw Error('Upgrade verification missing');
 if(!fs.existsSync(path.join(__dirname,'server-apply.json'))||!fs.existsSync(path.join(__dirname,'server-verify.json')))throw Error('Server release/health verification missing');
 const addresses=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
 for(const step of record.steps){
   const impl=await upgrades.erc1967.getImplementationAddress(step.proxy);
   if(impl.toLowerCase()!==step.implementation.toLowerCase()||ethers.keccak256(await ethers.provider.getCode(impl))!==step.codeHash)throw Error('Implementation drift '+step.name);
 }
 const quote=await ethers.getContractAt('QuoteModule',addresses.QuoteModule),book=await ethers.getContractAt('OrderBook',addresses.OrderBook);
 const cutoff=(await quote.getInitialWindowDeadlines(0))[0];
 if(cutoff!==0n){console.log('ALREADY_ACTIVE cutoff='+cutoff);if(!record.activated)throw Error('Activation journal requires reconciliation');return;}
 const before=await book.nextOrderId();
 if(process.env.NST_TWO_WINDOWS_RELEASE!=='activate'){console.log('ACTIVATION_PREFLIGHT_OK nextOrderId='+before+' no transaction');return;}
 if(record.activationTx)throw Error('Activation tx already recorded; inspect receipt, do not resubmit');
 const tx=await quote.initializeInitialWindows();record.activationTx=tx.hash;fs.writeFileSync(file,JSON.stringify(record,null,2));
 const receipt=await tx.wait(1,120000);if(receipt?.status!==1)throw Error('Activation not confirmed');
 const actual=(await quote.getInitialWindowDeadlines(0))[0];if(actual<before)throw Error('Invalid activation boundary');
 if(receipt.logs.some((log:any)=>log.topics[0]===ethers.id('Transfer(address,address,uint256)')))throw Error('Unexpected transfer during activation');
 if(actual>1n){const old=await quote.getInitialWindowDeadlines(actual-1n);if(old[0]!==0n||old[1]!==0n)throw Error('Historical deadline unexpectedly set');}
 record.activated=true;record.cutoffOrderId=actual.toString();record.activationBlock=receipt.blockNumber;fs.writeFileSync(file,JSON.stringify(record,null,2));
 console.log('ACTIVATED newOrderId>='+actual+' historical orders retain previous rules; tx='+tx.hash);
}main().catch(e=>{console.error(e.message);process.exitCode=1;});
