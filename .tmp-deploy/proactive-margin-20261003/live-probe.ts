import { ethers } from 'hardhat';
import fs from 'fs';
import path from 'path';

async function main() {
  const addresses = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../deployed-addresses.bscTestnet.uups.json'), 'utf8'));
  const core = await ethers.getContractAt('OptionsCore', addresses.OptionsCore);
  const settlement = await ethers.getContractAt('OptionsSettlementExerciseV2', addresses.OptionsSettlement);
  const next = Number(await core.nextOrderId());
  let candidate: any;
  for (let end = next - 1; end > Math.max(0, next - 61) && !candidate; end -= 5) {
    const results = await Promise.allSettled(Array.from({ length: Math.min(5, end) }, (_, i) => core.getOrder(end - i)));
    candidate = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []).find(o => Number(o.status) === 4 && o.sellerAdditionalMarginRate > 0n);
  }
  if (!candidate) throw Error('No recent LIVE positive-minimum seller order for a read-only probe; local coverage remains valid.');
  const min = (candidate.notionalUSDT * candidate.sellerAdditionalMarginRate + 9999n) / 10000n;
  const amount = min - 1n;
  const beforeMargin = candidate.currentMargin;
  let errorName = '';
  try {
    await ethers.provider.call({ to: addresses.OptionsSettlement, from: candidate.seller,
      data: settlement.interface.encodeFunctionData('addMargin', [candidate.orderId, amount]) });
    throw Error('Below-minimum eth_call unexpectedly succeeded');
  } catch (error: any) {
    const data = error.data || error.info?.error?.data;
    const parsed = typeof data === 'string' ? settlement.interface.parseError(data) : null;
    errorName = parsed?.name || '';
    if (errorName !== 'AdditionalMarginBelowMinimum') throw error;
  }
  const after = await core.getOrder(candidate.orderId);
  if (after.currentMargin !== beforeMargin || after.marginCallDeadline !== candidate.marginCallDeadline) throw Error('Order changed during read-only probe');
  const result = { orderId: Number(candidate.orderId), seller: candidate.seller,
    min: min.toString(), testedAmount: amount.toString(), errorName,
    marginUnchanged: true, deadlineUnchanged: true, broadcast: false };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(__dirname, 'live-probe.json'), JSON.stringify(result, null, 2));
}
main().catch(error => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
