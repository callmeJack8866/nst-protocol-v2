const hre = require('hardhat');

const upgrades = [
  {
    name: 'VolumeBasedFeed',
    proxy: '0x7a9D47603BcD94d92C6b65cF0eA4f8b2a57CADA6',
    current: '0xB3dC94817058176550Fc066432fA2082514A8B21',
    previous: '0x93205714777fb072C5C9bC4b9A7784CEe2126c8',
  },
  {
    name: 'FeedProtocol',
    proxy: '0xB6aF3ED86D1eC09A1724CfffB464bF1CBFb5E498',
    current: '0xe77A1391A8b376405E12Ff7363f76e9D171FeFe8',
    previous: '0xDB7F1f602649266D8B4fd9F9160ec98A553b86De',
  },
];

async function main() {
  const apply = process.argv.includes('--apply');
  const network = await hre.ethers.provider.getNetwork();
  if (network.chainId !== 97n) throw new Error(`Expected BSC testnet (97), got ${network.chainId}`);
  const [signer] = await hre.ethers.getSigners();
  for (const item of upgrades) {
    const implementation = await hre.upgrades.erc1967.getImplementationAddress(item.proxy);
    if (implementation.toLowerCase() !== item.current.toLowerCase()) {
      throw new Error(`${item.name} implementation changed: ${implementation}`);
    }
    const contract = new hre.ethers.Contract(
      item.proxy,
      ['function DEFAULT_ADMIN_ROLE() view returns (bytes32)', 'function hasRole(bytes32,address) view returns (bool)', 'function upgradeTo(address)'],
      signer,
    );
    if (!(await contract.hasRole(await contract.DEFAULT_ADMIN_ROLE(), signer.address))) {
      throw new Error(`${signer.address} is not ${item.name} admin`);
    }
    console.log(`${apply ? 'ROLLBACK' : 'DRY-RUN'} ${item.name} ${implementation} -> ${item.previous}`);
    if (apply) {
      const receipt = await (await contract.upgradeTo(item.previous)).wait();
      if (receipt.status !== 1 ||
          (await hre.upgrades.erc1967.getImplementationAddress(item.proxy)).toLowerCase() !== item.previous.toLowerCase()) {
        throw new Error(`${item.name} rollback verification failed`);
      }
      console.log(`${item.name} rollback confirmed tx=${receipt.hash}`);
    }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
