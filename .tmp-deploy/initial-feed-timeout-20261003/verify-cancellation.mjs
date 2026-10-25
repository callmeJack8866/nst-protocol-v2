import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { Contract, JsonRpcProvider } from 'ethers';
import { readCancellationFunds } from '../../frontend/src/services/orderCancellation.ts';

const dir = path.dirname(fileURLToPath(import.meta.url));
const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
const evidence = JSON.parse(fs.readFileSync(path.join(dir, 'chain-evidence.json'), 'utf8'));
const provider = new JsonRpcProvider(process.env.BSC_TESTNET_RPC || 'https://bsc-testnet-rpc.publicnode.com');
try {
  if ((await provider.getNetwork()).chainId !== 97n) throw Error('Wrong chain');
  if (await new Contract(addresses.USDT, ['function decimals() view returns (uint8)'], provider).decimals() !== 18n) throw Error('Unexpected token decimals');
  const before = evidence.transactions[0].order;
  const result = await readCancellationFunds(provider, evidence.transactions[1].timestamp, {
    orderId: 213, buyer: before.buyer, seller: before.seller, settlement: addresses.OptionsSettlement, vault: addresses.VaultManager, token: addresses.USDT,
  });
  if (result.txHash !== evidence.transactions[1].hash || result.reason !== 'ift' || result.buyerRefund !== 4800000000000000000n || result.sellerRefund !== 9500000000000000000n || result.sellerPenalty !== 500000000000000000n) throw Error('Historical funds mismatch');
  const output = JSON.stringify(result, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
  fs.writeFileSync(path.join(dir, 'cancellation-ui-live-read.json'), output);
  console.log('ACTUAL_UI_READER_OK: #213 buyerRefund=4.8 USDT sellerRefund=9.5 USDT penalty=0.5 USDT; no transaction sent.');
} catch (e) { console.error(e.shortMessage || e.message); process.exitCode = 1; }
finally { provider.destroy(); }
