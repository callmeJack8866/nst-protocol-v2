require('dotenv').config({ quiet: true });
const { ethers } = require('ethers');
const fs = require('fs');
const addresses = require('../../deployed-addresses.bscTestnet.uups.json');
const abi = require('../../artifacts/contracts/core/OptionsCore.sol/OptionsCore.json').abi;
async function main() {
 const p = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC || 'https://bsc-testnet-rpc.publicnode.com', 97, { staticNetwork:true, batchMaxCount:1 });
 const c = new ethers.Contract(addresses.OptionsCore,abi,p);
 const latest = await p.getBlockNumber();
 const order = await c.getOrder(213);
 console.log(JSON.stringify({ latest, createdAt:String(order.createdAt), status:String(order.status), escrow:String(order.premiumEscrowAmount), released:String(order.premiumReleasedAmount) }));
 const topic = new ethers.Interface(abi).getEvent('OrderCreated').topicHash;
 for (const range of [5000,10000,50000]) {
   const start = Date.now();
   try { const logs = await p.getLogs({address:addresses.OptionsCore,topics:[topic,ethers.zeroPadValue(ethers.toBeHex(213),32)],fromBlock:latest-range,toBlock:latest}); console.log(JSON.stringify({range,logs:logs.length,ms:Date.now()-start,blocks:logs.map(x=>x.blockNumber)})); }
   catch(e) { console.log(JSON.stringify({range,error:e.shortMessage||e.code, rpc:e.info?.error?.message||e.error?.message,ms:Date.now()-start})); }
 }
 p.destroy();
}
main().catch(e=>{ console.error(e.shortMessage||e.code||'PROBE_FAILED');process.exitCode=1; });
