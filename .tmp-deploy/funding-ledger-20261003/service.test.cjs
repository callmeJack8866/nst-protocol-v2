const test=require('node:test'),assert=require('node:assert/strict'),path=require('path');
const real=require('./backend/node_modules/ethers');const def=require('./backend/src/services/nst-funding-abi.json');
const servicePath=require.resolve('./backend/funding-dist/services/nst-funding.service.js');
const ethersPath=require.resolve('./backend/node_modules/ethers');
const db=require.resolve('./backend/funding-dist/config/database.js');
const iface=new real.ethers.Interface(def.abi.core);const encoded=iface.encodeEventLog(iface.getEvent('OrderCreated'),[213,'0x1111111111111111111111111111111111111111',true,100]);
const hash='0x'+'a'.repeat(64),blockHash='0x'+'b'.repeat(64);
const row={...encoded,address:def.addresses.core,index:0,transactionHash:hash,blockNumber:5};
const order={orderId:213n,buyer:'0x1111111111111111111111111111111111111111',seller:real.ethers.ZeroAddress,sellerType:0n,settlementToken:def.addresses.token,status:0n,premiumAmount:0n,premiumEscrowAmount:0n,premiumReleasedAmount:0n,buyerPremiumReserve:0n,buyerCurrentMargin:0n,currentMargin:0n,createdAt:100n,matchedAt:0n,settledAt:0n};
let fail=false,calls=0,tip=112;
class Provider {
 async send(){return '0x61'}async getBlockNumber(){return tip}async getBlock(n){return {hash:blockHash,timestamp:n*20}}
 async getLogs(filter){calls++;if(fail)throw Object.assign(Error('RPC stopped'),{code:'NETWORK_ERROR'});
  return filter.address.includes(def.addresses.core)&&filter.fromBlock<=5&&filter.toBlock>=5?[row]:[];}
 async getTransactionReceipt(){return {hash,status:1,blockNumber:5,logs:[row]}}
 async getTransaction(){return {from:order.buyer,to:def.addresses.core}}
}
class Contract {async getOrder(){return order}}
const records=new Map();
const database={__esModule:true,default:{keyValue:{findUnique:async({where})=>records.has(where.key)?{value:records.get(where.key)}:null,
 upsert:async({where,create,update})=>records.set(where.key,records.has(where.key)?update.value:create.value)}}};
require.cache[db]={id:db,filename:db,loaded:true,exports:database};
require.cache[ethersPath].exports={...real,ethers:{...real.ethers,JsonRpcProvider:Provider,Contract}};
process.env.NST_OPTIONS_CORE_CONTRACT=def.addresses.core;
const {getFundingLedger}=require(servicePath);
const settle=()=>new Promise(r=>setImmediate(r));
test('API returns syncing immediately; persisted complete coverage requires observed creation event',async()=>{
 const first=await getFundingLedger(213,97);assert.equal(first.complete,false);assert.equal(first.synchronizing,true);
 for(let i=0;i<20;i++)await settle();const second=await getFundingLedger(213,97);
 assert.equal(second.complete,true);assert.equal(second.createdSeen,true);assert.equal(second.fromBlock,4);assert.equal(second.toBlock,100);assert.equal(records.size,1);
});
test('fresh repeated refresh reads cache rather than rescanning',async()=>{
 const old=calls;const ledger=await getFundingLedger(213,97);await settle();assert.equal(calls,old);assert.equal(ledger.complete,true);
});
test('RPC failure does not advance cursor or erase confirmed historical rows',async()=>{
 const stored=JSON.parse([...records.values()][0]);stored.updatedAt=1;stored.events.push({name:'TEST_CONFIRMED',transactionHash:'0x'+ 'c'.repeat(64)});
 records.set([...records.keys()][0],JSON.stringify(stored));
 delete require.cache[servicePath];fail=true;tip=212;
 const next=require(servicePath);await next.getFundingLedger(213,97);for(let i=0;i<20;i++)await settle();
 const result=await next.getFundingLedger(213,97);
 assert.equal(result.events.some(x=>x.name==='TEST_CONFIRMED'),true);assert.equal(result.toBlock,100);
 assert.equal(result.complete,false);assert.ok(result.error);assert.equal(JSON.parse([...records.values()][0]).toBlock,100);
});
test('invalid order ids and another chain fail before enqueueing',async()=>{
 await assert.rejects(getFundingLedger(213,56),/supports/);await assert.rejects(getFundingLedger(-1,97),/Invalid/);
});
