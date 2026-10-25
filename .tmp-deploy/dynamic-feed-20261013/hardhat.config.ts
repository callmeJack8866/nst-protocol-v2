import config from '../../hardhat.config';
import path from 'path';
const root=path.resolve(__dirname,'../..');
const solidity:any=config.solidity;
export default {...config, solidity:{...solidity,overrides:{...solidity.overrides,'chain/contracts/feed/FeedProtocol.sol':{version:'0.8.20',settings:{optimizer:{enabled:true,runs:1},viaIR:true,evmVersion:'shanghai',metadata:{bytecodeHash:'none'}}}}},networks:{...config.networks, hardhat:{chainId:Number(process.env.TEST_CHAIN_ID||97),allowUnlimitedContractSize:true}},paths:{sources:path.join(__dirname,'chain/contracts'),tests:path.join(root,'test'),cache:path.join(__dirname,'chain-cache'),artifacts:path.join(__dirname,'chain-artifacts')}};
