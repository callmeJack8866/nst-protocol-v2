import {ethers} from 'hardhat';
import fs from 'node:fs';
async function main(){
const a=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
const core=await ethers.getContractAt('OptionsCore',a.OptionsCore),book=await ethers.getContractAt('OrderBook',a.OrderBook);
console.log('BOOK',await core.orderBook(),'CONFIGURED',a.OrderBook);
for(const id of [1,2,3,4,5,6,7,198,213,229]){
 for(const [label,fn] of [['core',()=>core.getOrder(id)],['book',()=>book.getOrder(id)],['quotes',()=>book.getQuotes(id)]] as const){
 try{const o=await fn();console.log(id,label,label==='quotes'?'length='+o.length:'status='+o.status+' buyer='+o.buyer)}catch(e:any){console.log(id,label,'ERROR',e.shortMessage||e.message)}
 }
}
}main().catch(e=>{console.error(e.message);process.exitCode=1});
