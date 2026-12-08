const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{parseEther}=req('ethers');
const prefix=process.env.CURRENCY_SOURCE_PREFIX||'',root=path.resolve('.');
function load(file,overrides={}){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;new Function('require','module','exports',code)(name=>overrides[name]||req(name),m,m.exports);return m.exports;}
const overrides={
 '../constants/assetPresets':load(path.join(root,'frontend/src/constants/assetPresets.ts')),
 '../utils/beijingTime':load(path.join(root,'frontend/src/utils/beijingTime.ts')),
 '../utils/underlyingPrice':load(path.join(root,'frontend/src/utils/underlyingPrice.ts')),
 '../contracts/config':{TARGET_CHAIN_ID:97,getContractAddresses:()=>({USDT:'0x'+'1'.repeat(40)})},
 '../utils/orderTransaction':{isTradeSuccessfulStatus:()=>false,readOrderTradeTransaction:()=>''},
 '../../../shared/quoteSelectionLifecycle.mts':{hasAcceptedQuoteTerms:()=>false},
 './TransactionHashPanel':{TransactionHashPanel:()=>null},
};
const component=load(prefix+'frontend/src/components/OrderDetailModal.tsx',overrides).OrderDetailModal;
const order={orderId:216,underlyingName:'农业银行',underlyingCode:'601288',market:'上交所',country:'中国大陆',assetCategory:'A股',refPrice:'6.80',notionalUSDT:parseEther('100'),settlementCurrency:'USDT',premiumRate:480,contractStructure:0,createdAt:1791900000,expiryTimestamp:1792504800};
const render=(data=order,props={})=>renderToStaticMarkup(React.createElement(component,{open:true,order:data,origin:'seller',onClose:()=>{},...props}));
const field=(html,label)=>{const match=html.match(new RegExp(label+'<\\/div><div[^>]*>(.*?)<\\/div>','s'));assert.ok(match,'missing field '+label);return match[1];};
for(const origin of ['buyer','seller'])for(const originalTermsOnly of [false,true])test(`${origin}, readonly=${originalTermsOnly}: reference 6.80 CNY, notional/settlement remain USDT`,()=>{const html=render(order,{origin,originalTermsOnly});assert.equal(field(html,'标的当前参考价'),'6.80 CNY');assert.match(field(html,'名义本金'),/^100(?:\.00)? USDT$/);assert.equal(field(html,'结算币种'),'USDT');assert.ok(!html.includes('6.80 USDT'));});
for(const market of ['上交所','深交所','北交所'])test(`${market} infers CNY even without stored asset category`,()=>{assert.equal(field(render({...order,market,assetCategory:undefined}),'标的当前参考价'),'6.80 CNY');});
test('explicit quote currency is distinct from USDT settlement for other markets',()=>{const html=render({...order,market:'港交所',assetCategory:'港股',quoteCurrency:'hkd'});assert.equal(field(html,'标的当前参考价'),'6.80 HKD');assert.equal(field(html,'结算币种'),'USDT');});
test('unknown underlying currency does not fall back to settlement currency',()=>{const html=render({...order,market:'未知市场',assetCategory:'其他',underlyingCode:'UNKNOWN',quoteCurrency:undefined});assert.equal(field(html,'标的当前参考价'),'6.80（币种待核验）');assert.equal(field(html,'结算币种'),'USDT');});
test('settlement token address mapping is preserved while reference uses CNY',()=>{const html=render({...order,settlementCurrency:undefined,settlementToken:'0x'+'1'.repeat(40)});assert.equal(field(html,'标的当前参考价'),'6.80 CNY');assert.equal(field(html,'结算币种'),'USDT');});
test('price precision is unchanged and absent prices are not invented',()=>{assert.equal(field(render({...order,refPrice:'0.0001'}),'标的当前参考价'),'0.0001 CNY');assert.equal(field(render({...order,refPrice:undefined}),'标的当前参考价'),'-- CNY');});
test('baseline reproduces the incorrect settlement unit in the actual detail component',()=>{const old=load('.tmp-deploy/reference-currency-20261018/original/frontend/src/components/OrderDetailModal.tsx',overrides).OrderDetailModal;const html=renderToStaticMarkup(React.createElement(old,{open:true,order,origin:'seller',onClose:()=>{}}));assert.equal(field(html,'当前参考价格'),'6.80 USDT');console.log('BASELINE reference=6.80 USDT; MODIFIED reference=6.80 CNY; settlement=USDT');});
