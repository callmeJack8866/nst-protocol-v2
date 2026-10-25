const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '../..');
const baselinePath = path.join(__dirname, 'original/artifacts/contracts/core/OptionsSettlementExerciseV2.sol/OptionsSettlementExerciseV2.json');
let test = fs.readFileSync(path.join(root, 'test/MarginRiskChain.test.ts'), 'utf8');
const marker = 'await optionsSettlement.waitForDeployment();';
if (test.split(marker).length !== 2) throw Error('Baseline fixture marker changed');
test = test.replace(marker, `${marker}
        // Generated local-only baseline replay: switch the fixture proxy to the archived implementation.
        const originalArtifact = JSON.parse(require('fs').readFileSync(${JSON.stringify(baselinePath)}, 'utf8'));
        const originalFactory = new ethers.ContractFactory(originalArtifact.abi, originalArtifact.bytecode, admin);
        const originalImplementation = await originalFactory.deploy();
        await originalImplementation.waitForDeployment();
        await (await optionsSettlement.upgradeTo(await originalImplementation.getAddress())).wait();`);
fs.writeFileSync(path.join(__dirname, 'baseline-fixture.test.ts'), test);
console.log('BASELINE_FIXTURE_CREATED: original deployed V2 bytecode; local Hardhat only.');
