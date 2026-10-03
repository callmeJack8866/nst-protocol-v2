const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { ethers } = require('ethers');
const book = require('../../deployed-addresses.bscTestnet.uups.json');
const verifyOnly = process.argv.includes('--verify-only');
async function main() {
  const provider = new ethers.JsonRpcProvider(process.env.BSC_TESTNET_RPC, 97, { batchMaxCount: 1 });
  const signer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  const core = new ethers.Contract(book.OptionsCore, [
    'function hasRole(bytes32,address) view returns(bool)',
    'function revokeRole(bytes32,address)',
  ], signer);
  const role = ethers.id('SETTLEMENT_ROLE');
  const admin = await core.hasRole(ethers.ZeroHash, signer.address);
  const granted = await core.hasRole(role, book.MarginCallManager);
  if (!admin) throw new Error('Rollback signer lacks core admin role');
  if (verifyOnly) { console.log('CHAIN_ROLLBACK_READY', granted); return; }
  if (granted) {
    const tx = await core.revokeRole(role, book.MarginCallManager);
    const receipt = await tx.wait();
    if (receipt?.status !== 1) throw new Error('Role revocation did not confirm');
  }
  console.log('CHAIN_MARGIN_MANAGER_ROLE_REVOKED');
}
main().catch((error) => { console.error(error.shortMessage || error.message); process.exitCode = 1; });
