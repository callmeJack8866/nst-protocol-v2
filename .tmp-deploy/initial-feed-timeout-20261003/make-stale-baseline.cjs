const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const dir = __dirname;
const artifact = execFileSync('git', ['show', 'HEAD:artifacts/contracts/core/OptionsCore.sol/OptionsCore.json']);
fs.writeFileSync(path.join(dir, 'original-core-artifact.json'), artifact);
let test = fs.readFileSync('test/MarginRiskChain.test.ts', 'utf8');
const anchor = 'await optionsCore.waitForDeployment();';
if (test.split(anchor).length !== 2) throw Error('Fixture anchor changed');
test = test.replace(anchor, `${anchor}
        const archived = require('./original-core-artifact.json');
        const oldCore = await new ethers.ContractFactory(archived.abi, archived.bytecode, admin).deploy();
        await oldCore.waitForDeployment();
        await optionsCore.connect(admin).upgradeTo(await oldCore.getAddress());`);
fs.writeFileSync(path.join(dir, 'stale-baseline.test.ts'), test);
console.log('Archived baseline Core fixture generated; no workspace source replaced.');
