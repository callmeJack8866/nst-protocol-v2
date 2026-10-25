const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const compilerDir = 'C:/Users/MT/AppData/Local/hardhat-nodejs/Cache/compilers-v2/windows-amd64';
const compiler = path.join(compilerDir, fs.readdirSync(compilerDir).find(n => n.includes('v0.8.20') && n.endsWith('.exe')));
const builds = fs.readdirSync('artifacts/build-info').map(n => ({p:path.join('artifacts/build-info',n), t:fs.statSync(path.join('artifacts/build-info',n)).mtimeMs})).sort((a,b)=>b.t-a.t);
const rows = [];
for (const n of ['modules/QuoteModule','core/OptionsCore','feed/FeedProtocol']) {
  const source = `contracts/${n}.sol`, name=n.split('/').pop();
  const b = builds.map(x => JSON.parse(fs.readFileSync(x.p))).find(x => x.output.contracts?.[source]?.[name]?.evm?.deployedBytecode?.object);
  const input=b.input;
  input.settings.outputSelection = {[source]:{[name]:['evm.deployedBytecode.object']}};
  // Solidity v0.8.20 default sequence, removing only FullInliner ('i').
  input.settings.optimizer.details = {yulDetails:{optimizerSteps:'dhfoDgvulfnTUtnIf[xa[r]EscLMcCTUtTOntnfDIulLculVcul[j]Tpeulxa[rul]xa[r]cLgvfCTUca[r]LSsTFOtfDnca[r]Iulc]jmul[jul]VcTOculjmul:fDnTOc'}};
  input.settings.evmVersion = 'shanghai';
  const result=spawnSync(compiler,['--standard-json'],{input:JSON.stringify(input),encoding:'utf8',maxBuffer:64*1024*1024});
  const output=JSON.parse(result.stdout);
  const errors=(output.errors||[]).filter(e=>e.severity==='error');
  if(errors.length) throw Error(JSON.stringify(errors));
  const row={name,bytes:output.contracts[source][name].evm.deployedBytecode.object.length/2,baseline:b.output.contracts[source][name].evm.deployedBytecode.object.length/2};
  rows.push(row); console.log(JSON.stringify(row));
}
fs.writeFileSync(path.join(__dirname,'size-no-full-inline.json'),JSON.stringify(rows,null,2));
