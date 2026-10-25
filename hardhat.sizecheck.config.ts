import config from './hardhat.config';
export default {...config, networks: {...config.networks,
  hardhat: {chainId: 97, allowUnlimitedContractSize: false},
}};
