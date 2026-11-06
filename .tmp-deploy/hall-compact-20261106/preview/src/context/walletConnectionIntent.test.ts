import test from 'node:test';
import assert from 'node:assert/strict';
import { readDisconnected, saveDisconnected, requestWalletAccountSelection } from './walletConnectionIntent.ts';

test('explicit disconnect persists across reload and explicit connect clears it', () => {
  const data = new Map<string,string>();
  const storage = { getItem: (k:string)=>data.get(k) ?? null, setItem:(k:string,v:string)=>{data.set(k,v);}, removeItem:(k:string)=>{data.delete(k);} };
  assert.equal(readDisconnected(storage),false);
  saveDisconnected(true,storage);
  assert.equal(readDisconnected(storage),true);
  saveDisconnected(false,storage);
  assert.equal(readDisconnected(storage),false);
});
test('account switch explicitly requests account selection permission', async () => {
  const calls: unknown[]=[];
  await requestWalletAccountSelection({request:async args=>{calls.push(args);return [];}});
  assert.deepEqual(calls,[{method:'wallet_requestPermissions',params:[{eth_accounts:{}}]}]);
});
test('unsupported selector and user cancellation never silently reconnect old account', async () => {
  await assert.rejects(requestWalletAccountSelection({request:async()=>{throw {code:4200};}}),/不支持网页选择账号/);
  const cancel={code:4001};
  await assert.rejects(requestWalletAccountSelection({request:async()=>{throw cancel;}}),error=>error===cancel);
});
