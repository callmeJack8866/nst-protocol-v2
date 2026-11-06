const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts');
const mode=process.argv[2];assert.ok(['baseline','modified'].includes(mode));
let derive;
if(mode==='baseline'){
  const ts=require(path.join(service,'node_modules/typescript'));
  const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'original/services/trade-alerts/src/domain.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const m=new Module(path.join(service,'baseline-domain.cjs'),module);m.filename=path.join(service,'baseline-domain.cjs');m.paths=Module._nodeModulePaths(service);m._compile(code,m.filename);derive=m.exports.deriveIntents;
}else derive=require(path.join(service,'dist/domain.js')).deriveIntents;
const s={id:'97:core:232',chainId:97,contract:'core',orderId:232,buyer:'0x0000000000000000000000000000000000000001',seller:'0x0000000000000000000000000000000000000002',status:2,name:'test',code:'test',quoteCurrency:'CNY',price:'7210000000000000000',strike:'6800000000000000000',feedCycle:'',initialCycle:'initial',initialDeadline:0,startedAt:0,marginDeadline:0,marginSide:0,decimals:18,outcomes:'待核验',blockNumber:100};
const actual=derive(null,s,'https://165.154.40.91','price-proof')[0].payload.price;
assert.equal(actual,mode==='baseline'?'68000000000000000.0 CNY':'6.8 CNY');
console.log(JSON.stringify({mode,inputStrike:s.strike,quoteCurrency:s.quoteCurrency,actual,expectedScale:18,correct:actual==='6.8 CNY'}));
