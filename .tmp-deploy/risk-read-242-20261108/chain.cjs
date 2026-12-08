const fs=require('node:fs'),path=require('node:path'),ethers=require('ethers');
require('dotenv').config({quiet:true});
const dir=__dirname,file=path.join(dir,'chain-release.json');
const artifact=require('../../artifacts/contracts/readers/MarginRiskReader.sol/MarginRiskReader.json');
const addresses=require('../../deployed-addresses.bscTestnet.uups.json');
const old='0xf4f5F843a475e28071c78DCb4b592a4Ff48e8E36';
const provider=new ethers.JsonRpcProvider('https://bsc-testnet-rpc.publicnode.com',97,{staticNetwork:true,batchMaxCount:1});
const refs=[addresses.OptionsCore,addresses.FeedProtocol,addresses.VolumeBasedFeed];
let record=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{oldReader:old,refs,creationCodeHash:ethers.keccak256(artifact.bytecode),transactions:[]};
const stringify=v=>JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x,2);
const save=()=>fs.writeFileSync(file,stringify(record));
async function check(){
 const receipt=await provider.getTransactionReceipt(record.txHash);
 if(!receipt){record.receiptStatus='pending-or-unconfirmed';save();throw Error('Deployment receipt not confirmed; do not broadcast again');}
 if(receipt.status!==1)throw Error('Deployment reverted');
 if(receipt.contractAddress.toLowerCase()!==record.reader.toLowerCase())throw Error('Unexpected deployment address');
 record.receipt={status:receipt.status,hash:receipt.hash,blockNumber:receipt.blockNumber,contractAddress:receipt.contractAddress,gasUsed:receipt.gasUsed.toString()};
 const reader=new ethers.Contract(record.reader,artifact.abi,provider);
 const actual=await Promise.all([reader.optionsCore(),reader.feedProtocol(),reader.volumeBasedFeed()]);
 if(JSON.stringify(actual.map(x=>x.toLowerCase()))!==JSON.stringify(refs.map(x=>x.toLowerCase())))throw Error('Dependency mismatch');
 const block=Number(BigInt(await provider.send('eth_blockNumber',[])));
 record.readOnlyAcceptance={block,order242:{buyer:(await reader.getMarginRiskSnapshot(242,true,{blockTag:block})).toObject(),seller:(await reader.getMarginRiskSnapshot(242,false,{blockTag:block})).toObject()}};
 record.runtimeHash=ethers.keccak256(await provider.getCode(record.reader));
 record.receiptStatus='confirmed'; save(); console.log(stringify(record));
}
(async()=>{
 if(Number(BigInt(await provider.send('eth_chainId',[])))!==97)throw Error('Wrong chain');
 if(record.txHash){await check();return;}
 if(process.argv[2]!=='--deploy')throw Error('Deployment mode required');
 if(!process.env.PRIVATE_KEY)throw Error('Testnet deploy signer missing');
 const wallet=new ethers.Wallet(process.env.PRIVATE_KEY,provider);
 const factory=new ethers.ContractFactory(artifact.abi,artifact.bytecode,wallet);
 const request=await factory.getDeployTransaction(...refs);
 await provider.call({...request,from:wallet.address}); // creation simulation only
 const estimate=await provider.estimateGas({...request,from:wallet.address});
 const nonce=await provider.getTransactionCount(wallet.address,'pending');
 const gasPrice=(await provider.getFeeData()).gasPrice;
 const gasLimit=estimate*12n/10n;
 if(!gasPrice || gasLimit>4000000n)throw Error('Gas guard');
 if(await provider.getBalance(wallet.address)<gasLimit*gasPrice)throw Error('Testnet BNB insufficient');
 const raw=await wallet.signTransaction({...request,chainId:97,nonce,gasLimit,gasPrice,type:0});
 record={...record,signer:wallet.address,nonce,reader:ethers.getCreateAddress({from:wallet.address,nonce}),txHash:ethers.keccak256(raw),gasLimit:gasLimit.toString(),gasPrice:gasPrice.toString(),receiptStatus:'broadcast-intent-recorded'};
 save(); // Never log or persist the signed raw transaction or signer key.
 const tx=await provider.broadcastTransaction(raw);
 if(tx.hash!==record.txHash)throw Error('Broadcast hash mismatch');
 await tx.wait(2,120000);
 await check();
})().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;}).finally(()=>provider.destroy());
