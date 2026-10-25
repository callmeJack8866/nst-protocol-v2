import {expect} from 'chai';
import {ethers, artifacts} from 'hardhat';
import {getQuoteModuleFactory} from './quoteModuleFactory';

describe('Two-window release bytecode gate', function () {
  for (const name of ['QuoteModule','OptionsCore','OptionsSettlementExerciseV2','FeedProtocol','VolumeBasedFeed','InitialTradeCancellation']) {
    it(`${name} fits EIP-170 and deploys as immutable implementation`, async function () {
      const artifact = await artifacts.readArtifact(name);
      expect((artifact.deployedBytecode.length - 2) / 2).to.be.at.most(24576);
      const factory = name === 'QuoteModule' ? await getQuoteModuleFactory() : await ethers.getContractFactory(name);
      const implementation = await factory.deploy();
      await implementation.waitForDeployment();
      expect((await ethers.provider.getCode(await implementation.getAddress())).length).to.be.greaterThan(2);
    });
  }
});
