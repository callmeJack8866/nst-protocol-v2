const fs=require('fs'),path=require('path'),cp=require('child_process');
const base=__dirname,key='chain/contracts/feed/FeedProtocol.sol';
const infos=fs.readdirSync(path.join(base,'chain-artifacts/build-info')).map(name=>JSON.parse(fs.readFileSync(path.join(base,'chain-artifacts/build-info',name)))).filter(info=>info.output.contracts?.[key]?.FeedProtocol);
const info=infos.find(info=>info.input.settings.evmVersion==='shanghai')||infos[0];
const binary=path.resolve('.hh-localappdata/hardhat-nodejs/Cache/compilers-v2/windows-amd64/solc-windows-amd64-v0.8.20+commit.a1b79de6.exe');
async function run(name,details){
 const input=JSON.parse(JSON.stringify(info.input));input.sources[key].content=fs.readFileSync('contracts/feed/FeedProtocol.sol','utf8');input.settings.evmVersion='shanghai';input.settings.optimizer={enabled:true,runs:1,details};input.settings.outputSelection={[key]:{'FeedProtocol':['evm.deployedBytecode','evm.bytecode','abi','storageLayout']}};
 const result=await new Promise(resolve=>{const child=cp.spawn(binary,['--standard-json'],{stdio:['pipe','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);child.on('close',exit=>resolve({stdout,stderr,exit}));child.stdin.end(JSON.stringify(input));});
 const output=JSON.parse(result.stdout.slice(result.stdout.indexOf('{'))),errors=(output.errors||[]).filter(error=>error.severity==='error');
 const size=output.contracts?.[key]?.FeedProtocol?.evm.deployedBytecode.object.length/2;
 fs.writeFileSync(path.join(base,'size-'+name+'.json'),JSON.stringify({details,size,errors,exit:result.exit},null,2));console.log(name+' size='+size+' errors='+errors.length);
}
Promise.all([run('no-inliner',{inliner:false}),run('documented-yul',{yulDetails:{optimizerSteps:'dhfoD[xarrscLMcCTU]uljmul:fDnTOc'}})]).catch(e=>{console.error(e.message);process.exitCode=1;});
