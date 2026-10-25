import {ethers,network} from 'hardhat';
import fs from 'fs';import path from 'path';
async function main(){
 const record=JSON.parse(fs.readFileSync(path.join(__dirname,'chain-audit.json'),'utf8'));
 if(!record.verified||Number((await ethers.provider.getNetwork()).chainId)!==97)throw Error('Only verified BSC Testnet release');
 const req=new ethers.FetchRequest((network.config as any).url);req.timeout=20000;
 const provider=new ethers.JsonRpcProvider(req,97,{staticNetwork:true,cacheTimeout:-1}),block=await provider.getBlockNumber();
 const slot=await provider.send('eth_getStorageAt',[record.proxy,'0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',ethers.toQuantity(block)]);
 if(slot.slice(-40).toLowerCase()!==record.implementation.slice(2).toLowerCase())throw Error('Implementation drift');
 const oldCode=await provider.getCode(record.oldImplementation,block);
 if(ethers.keccak256(oldCode)!=='0x8fba5ada19d5caf4c7aa17716be7404ef3c2307670de913cac45e973ea69121f')throw Error('Old implementation drift');
 const feed=new ethers.Contract(record.proxy,['function nextRequestId() view returns(uint256)','function upgradeToAndCall(address,bytes)'],provider);
 if(String(await feed.nextRequestId({blockTag:block}))!==record.nextRequestId)throw Error('New requests exist: stop downgrade; use a compatible rollback implementation retaining tier 3');
 if(process.env.NST_DYNAMIC_ROLLBACK!=='true'){console.log('CHAIN_ROLLBACK_PREFLIGHT_OK noNewRequests=true noTransactionSent=true');provider.destroy();return;}
 const [signer]=await ethers.getSigners(),tx=await feed.connect(signer).getFunction('upgradeToAndCall')(record.oldImplementation,'0x'),receipt=await tx.wait();
 if(receipt?.status!==1)throw Error('Rollback receipt failed');
 fs.writeFileSync(path.join(__dirname,'chain-rollback-applied.json'),JSON.stringify({txHash:tx.hash,status:receipt.status,oldImplementation:record.oldImplementation},null,2));
 console.log('CHAIN_ROLLBACK_APPLIED '+tx.hash);provider.destroy();
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
