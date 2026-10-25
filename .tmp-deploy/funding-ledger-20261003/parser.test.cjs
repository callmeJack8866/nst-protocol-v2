const test=require('node:test');const assert=require('node:assert/strict');const {ethers}=require('ethers');
const {parseFundingReceipt}=require('./backend/funding-dist/services/nst-funding-parser.js');
const def=require('./backend/src/services/nst-funding-abi.json');
const interfaces=Object.fromEntries(Object.entries(def.abi).map(([k,a])=>[k,new ethers.Interface(a)]));
const addresses=def.addresses;
const buyer='0x1111111111111111111111111111111111111111',seller='0x2222222222222222222222222222222222222222';
const txHash='0x'+'a'.repeat(64);const u=n=>ethers.parseEther(String(n));
function log(source,name,args,index){const e=interfaces[source].encodeEventLog(interfaces[source].getEvent(name),args);return {address:addresses[source],...e,index};}
function parse(logs,before,overrides={}) {return parseFundingReceipt({orderId:213,receipt:{hash:txHash,status:1,blockNumber:100,logs},
 transaction:{from:buyer,to:addresses.core},order:{buyer,seller,premiumEscrowAmount:0n},before,interfaces,addresses,...overrides});}
const create=index=>log('core','OrderCreated',[213,buyer,true,100],index);
test('creation fee payer is actual order creator, not the connected viewer',()=>{
 const out=parse([log('token','Transfer',[buyer,addresses.vault,u(1)],0),log('vault','FeeCollected',[addresses.token,u(1),'creation_fee',100],1),create(2)]);
 assert.equal(out.unresolved.length,0);assert.equal(out.rows.find(x=>x.category==='fee').payer,buyer);assert.equal(out.rows.find(x=>x.category==='fee').amount,u(1).toString());
});
test('seller quote fee comes from submitted quote seller, including repeated quote history',()=>{
 const out=parse([log('vault','FeeCollected',[addresses.token,u(1),'quote_service_fee',100],0),log('core','QuoteSubmitted',[213,70,seller,510,100],1)]);
 assert.equal(out.rows[0].payer,seller);assert.equal(out.rows[0].category,'fee');
});
test('actual locked trading fee is recorded without fabricating a new wallet transfer',()=>{
 const out=parse([log('vault','FeeCollected',[addresses.token,u(1),'trading_fee',100],0),log('core','InitialFeedRequired',[213,buyer,seller,100],1)]);
 assert.equal(out.rows[0].amount,u(1).toString());assert.equal(out.rows.filter(x=>x.category==='cash').length,0);
});
function release(incoming){const logs=[log('vault','MarginTransferred',[buyer,seller,addresses.token,u(51),'pr',100],0),
 log('settlement','OrderFeeDetailRecorded',[213,ethers.encodeBytes32String('p'),ethers.encodeBytes32String('pr'),u(51),buyer,seller,ethers.encodeBytes32String('st')],1)];
 if(incoming)logs.push(log('token','Transfer',[addresses.vault,seller,u(151)],2));return logs;}
test('pool release without wallet transfer does not mean seller received premium',()=>{
 assert.equal(parse(release(false)).rows.filter(x=>x.category==='premium_receipt').length,0);
});
test('seat payout to a designated receiving wallet retains actual receiver and seller beneficiary',()=>{
 const receiver='0x4444444444444444444444444444444444444444';
 const logs=release(false);logs.push(log('vault','MarginTransferred',[seller,receiver,addresses.token,u(151),'stp',100],2));
 logs.push(log('token','Transfer',[addresses.vault,receiver,u(151)],3));
 const out=parse(logs),row=out.rows.find(x=>x.category==='premium_receipt');
 assert.equal(row.receiver,receiver);assert.equal(row.beneficiary,seller);assert.equal(row.amount,u(51).toString());
});
test('premium receipt is only 51 within 151 collateral-inclusive payout',()=>{
 const out=parse(release(true));assert.equal(out.rows.find(x=>x.category==='premium_receipt').amount,u(51).toString());assert.equal(out.rows.find(x=>x.category==='cash').amount,u(151).toString());
});
test('two business order ids in one receipt fail closed rather than allocate all fees twice',()=>{
 assert.throws(()=>parse([create(0),log('core','OrderCreated',[214,buyer,true,100],1)]),/Ambiguous/);
});
test('logs emitted by an unrelated address cannot prove premium wallet arrival',()=>{
 const logs=release(true);logs[2].address=buyer;assert.equal(parse(logs).rows.filter(x=>x.category==='premium_receipt').length,0);
});
test('initial cancellation proves premium refund separately from seller collateral and penalty',()=>{
 const out=parse([log('token','Transfer',[addresses.vault,buyer,u(4.8)],0),log('token','Transfer',[addresses.vault,seller,u(9.5)],1),
 log('vault','FeeCollected',[addresses.token,u(.5),'penalty',100],2),log('settlement','OrderCancelled',[213,'ift',100],3)],{buyer,seller,premiumEscrowAmount:u(4.8)});
 assert.equal(out.rows.find(x=>x.category==='premium_refund').amount,u(4.8).toString());assert.equal(out.rows.find(x=>x.category==='penalty').payer,seller);
});
test('feed fees follow actual USDT transfers; not fee tiers or number of requests',()=>{
 const out=parse([log('token','Transfer',[buyer,addresses.feed,u(1.5)],0),log('token','Transfer',[seller,addresses.feed,u(1.5)],1),
 log('feed','FeedRequested',[1,213,'NAME','CODE','SSE','CN',0,0,0,1,100],2)]);
 assert.equal(out.rows.filter(x=>x.category==='feed').length,2);assert.equal(out.rows.filter(x=>x.category==='fee').length,0);
});
test('unsupported fee payer remains an explicit unresolved coverage issue',()=>{
 const out=parse([log('vault','FeeCollected',[addresses.token,u(1),'unknown_fee',100],0),create(1)]);assert.equal(out.unresolved.length,1);assert.equal(out.rows.length,0);
});
