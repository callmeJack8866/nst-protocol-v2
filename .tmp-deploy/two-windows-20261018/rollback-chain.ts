import {ethers,upgrades} from 'hardhat';
import fs from 'node:fs';
import path from 'node:path';
async function main(){
 if((await ethers.provider.getNetwork()).chainId!==97n)throw Error('Expected BSC Testnet');
 const record=JSON.parse(fs.readFileSync(path.join(__dirname,'chain-release.json'),'utf8'));
 const a=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
 const quote=await ethers.getContractAt('QuoteModule',a.QuoteModule),book=await ethers.getContractAt('OrderBook',a.OrderBook);
 const cutoff=(await quote.getInitialWindowDeadlines(0))[0],next=await book.nextOrderId();
 if(cutoff>0n&&next>cutoff)throw Error('New-rule orders exist: blanket rollback blocked; reconcile their deadlines/funds first');
 const plan=[];
 for(const step of [...record.steps].reverse()){
   const prior=record.old.find((x:any)=>x.name===step.name);
   if((await upgrades.erc1967.getImplementationAddress(step.proxy)).toLowerCase()!==step.implementation.toLowerCase())throw Error('Concurrent implementation change');
   if(ethers.keccak256(await ethers.provider.getCode(prior.implementation))!==prior.implementationHash)throw Error('Old code hash mismatch');
   const proxy=new ethers.Contract(step.proxy,['function upgradeTo(address)'],(await ethers.getSigners())[0]);
   await proxy.upgradeTo.staticCall(prior.implementation);
   plan.push({name:step.name,proxy:step.proxy,restore:prior.implementation});
 }
 console.log('ROLLBACK_PREFLIGHT_OK no writes '+JSON.stringify(plan));
 if(process.env.NST_TWO_WINDOWS_RELEASE!=='rollback')return;
 const results=[];
 for(const step of plan){
   const c=new ethers.Contract(step.proxy,['function upgradeTo(address)'],(await ethers.getSigners())[0]);
   const tx=await c.upgradeTo(step.restore);results.push({...step,tx:tx.hash});
   fs.writeFileSync(path.join(__dirname,'chain-rollback.json'),JSON.stringify(results,null,2));
   if((await tx.wait(1,120000))?.status!==1)throw Error('Rollback transaction failed');
 }
}main().catch(e=>{console.error(e.message);process.exitCode=1;});
