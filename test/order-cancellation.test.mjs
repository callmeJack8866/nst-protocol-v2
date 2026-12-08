import test from 'node:test';
import assert from 'node:assert/strict';
import { Interface } from 'ethers';
import { parseCancellationFunds, readCancellationFunds } from '../frontend/src/services/orderCancellation.ts';

const parties = { orderId: 213, buyer: '0x556330070784C7c963d0c8B1889e072f7980B036', seller: '0x32EbcC7e4404e4a277AE983F29ECA94BbFFF10F4', settlement: '0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60', vault: '0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223', token: '0x6ae0833E637D1d99F3FCB6204860386f6a6713C0' };
const iface = new Interface(['event OrderCancelled(uint256 indexed orderId, string reason, uint256 timestamp)', 'function cancelOrderDueToFeedTimeout(uint256 orderId)', 'event Transfer(address indexed from, address indexed to, uint256 value)', 'event FeeCollected(address indexed token, uint256 amount, string feeType, uint256 timestamp)']);
const log = (address, name, args) => ({ address, ...iface.encodeEventLog(iface.getEvent(name), args) });
const receipt = { status: 1, hash: '0xb53a8906cb208235a13d38c60486abfda7fe0d31c83634cdae2551af4d015fe6', to: parties.settlement, logs: [
  log(parties.token, 'Transfer', [parties.vault, parties.buyer, 4800000000000000000n]),
  log(parties.token, 'Transfer', [parties.vault, parties.seller, 9500000000000000000n]),
  log(parties.vault, 'FeeCollected', [parties.token, 500000000000000000n, 'penalty', 1790458105]),
  log(parties.settlement, 'OrderCancelled', [213, 'ift', 1790458105]),
] };
const data = iface.encodeFunctionData('cancelOrderDueToFeedTimeout', [213]);

test('new confirmation timeout: trusted module, real transfers, duplicate and spoof checks', () => {
  const quoteModule = '0x0000000000000000000000000000000000000011';
  const core = '0x0000000000000000000000000000000000000012';
  const window = new Interface(['event InitialWindowTimeout(uint256 indexed orderId,bool confirmationTimeout,uint256 buyerRefund,uint256 sellerRefund,uint256 timestamp)', 'function cancelInitialWindowTimeout(uint256 orderId)']);
  const event = { address: quoteModule, ...window.encodeEventLog(window.getEvent('InitialWindowTimeout'), [213,true,48n,100n,1000]) };
  const logs = [event,log(parties.token,'Transfer',[parties.vault,parties.buyer,48n]),log(parties.token,'Transfer',[parties.vault,parties.seller,100n])];
  const args = {...parties,core,quoteModule};
  for (const viaCore of [false,true]) {
    const r = {...receipt,to:viaCore?core:parties.settlement,logs};
    const input = viaCore?window.encodeFunctionData('cancelInitialWindowTimeout',[213]):data;
    const result = parseCancellationFunds(r,input,args);
    assert.equal(result.reason,'sct'); assert.equal(result.buyerRefund,48n); assert.equal(result.sellerRefund,100n); assert.equal(result.sellerPenalty,0n);
    assert.throws(()=>parseCancellationFunds({...r,logs:[...logs,logs[1]]},input,args));
    assert.throws(()=>parseCancellationFunds({...r,logs:[{...event,address:core},...logs.slice(1)]},input,args));
    assert.throws(()=>parseCancellationFunds({...r,status:0},input,args));
  }
});

test('receipt amounts: buyer 4.8, seller 9.5, penalty 0.5; unrelated token ignored', () => {
  const unrelated = log('0x0000000000000000000000000000000000000001', 'Transfer', [parties.vault, parties.buyer, 999n]);
  const result = parseCancellationFunds({ ...receipt, logs: [...receipt.logs, unrelated] }, data, parties);
  assert.equal(result.buyerRefund, 4800000000000000000n);
  assert.equal(result.sellerRefund, 9500000000000000000n);
  assert.equal(result.sellerPenalty, 500000000000000000n);
  assert.equal(result.reason, 'ift');
});
test('no amount claim for mismatched order, failed receipt, different contract or missing event', () => {
  assert.throws(() => parseCancellationFunds(receipt, data, { ...parties, orderId: 214 }));
  assert.throws(() => parseCancellationFunds({ ...receipt, status: 0 }, data, parties));
  assert.throws(() => parseCancellationFunds({ ...receipt, to: parties.vault }, data, parties));
  assert.throws(() => parseCancellationFunds({ ...receipt, logs: receipt.logs.slice(0, 3) }, data, parties));
});
test('on-demand block lookup is bounded and includes cancellation exactly at chain head', async () => {
  let blockReads = 0, queried;
  const provider = {
    getBlockNumber: async () => 134000000,
    getBlock: async n => { blockReads++; return { timestamp: 1656458105 + n }; },
    getLogs: async filter => { queried = filter; return [{ ...receipt.logs[3], transactionHash: receipt.hash }]; },
    getTransactionReceipt: async () => receipt,
    getTransaction: async () => ({ data }),
  };
  const result = await readCancellationFunds(provider, 1790458105, {...parties,core:'0x0000000000000000000000000000000000000012'});
  assert.ok(blockReads <= 32); assert.equal(queried.fromBlock, 134000000); assert.equal(queried.toBlock, 134000000);
  assert.equal(result.sellerPenalty, 500000000000000000n);
});
