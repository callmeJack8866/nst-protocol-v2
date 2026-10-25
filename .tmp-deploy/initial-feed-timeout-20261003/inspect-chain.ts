import { ethers, artifacts, upgrades } from 'hardhat';
import fs from 'fs';
import path from 'path';

async function main() {
  if ((await ethers.provider.getNetwork()).chainId !== 97n) throw Error('Expected chain 97');
  const addresses = JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json', 'utf8'));
  const interfaces: any[] = [];
  for (const name of ['OptionsCore', 'OptionsSettlementExerciseV2', 'FeedProtocol', 'VolumeBasedFeed', 'VaultManagerV2', 'MockERC20']) {
    interfaces.push([name, new ethers.Interface((await artifacts.readArtifact(name)).abi)]);
  }
  const core = await ethers.getContractAt('OptionsCore', addresses.OptionsCore);
  const config = await ethers.getContractAt('Config', addresses.Config);
  const result: any = { chainId: 97, transactions: [] };
  for (const hash of ['0xaba12fdc3754d6d692d37f96cb540a93b42ade4b88b856090e755541dfcb023c', '0xb53a8906cb208235a13d38c60486abfda7fe0d31c83634cdae2551af4d015fe6']) {
    const receipt = await ethers.provider.getTransactionReceipt(hash);
    const tx = await ethers.provider.getTransaction(hash);
    if (!receipt || !tx) throw Error(`Missing transaction ${hash}`);
    const block = await ethers.provider.getBlock(receipt.blockNumber);
    const record: any = { hash, status: receipt.status, from: tx.from, to: tx.to, block: receipt.blockNumber, timestamp: block?.timestamp, utc: new Date(Number(block?.timestamp) * 1000).toISOString(), input: tx.data, events: [] };
    for (const [name, iface] of interfaces) {
      try { const parsed = iface.parseTransaction({ data: tx.data }); if (parsed) record.method = { contract: name, name: parsed.name, args: parsed.args.toArray() }; } catch {}
    }
    for (const log of receipt.logs) {
      for (const [name, iface] of interfaces) {
        try { const parsed = iface.parseLog(log); if (parsed) { record.events.push({ address: log.address, index: log.index, contract: name, name: parsed.name, args: parsed.args.toArray() }); break; } } catch {}
      }
    }
    try {
      const o = await core.getOrder(213, { blockTag: receipt.blockNumber });
      record.order = Object.fromEntries(['buyer','seller','status','matchedAt','strikePrice','lastFeedPrice','premiumAmount','premiumEscrowAmount','currentMargin','settledAt'].map(k => [k, o[k]]));
      record.deadlineSeconds = await config.initialFeedDeadline({ blockTag: receipt.blockNumber });
      record.penaltyRateBp = await config.initialFeedPenaltyRate({ blockTag: receipt.blockNumber });
    } catch (e: any) { record.historicalReadError = e.shortMessage || e.message; }
    result.transactions.push(record);
  }
  result.current = { implementation: await upgrades.erc1967.getImplementationAddress(addresses.OptionsSettlement), initialFeedDeadline: await config.initialFeedDeadline(), penaltyRateBp: await config.initialFeedPenaltyRate() };
  const out = JSON.stringify(result, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
  fs.writeFileSync(path.join(__dirname, 'chain-evidence.json'), out);
  console.log(out);
}
main().catch(e => { console.error(e.shortMessage || e.message); process.exitCode = 1; });
