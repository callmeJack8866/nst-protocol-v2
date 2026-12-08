const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const ts = req('typescript');
function compile(source, vars = {}) {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} };
  new Function('require', 'module', 'exports', ...Object.keys(vars), js)(req, m, m.exports, ...Object.values(vars));
  return m.exports;
}
const validation = compile(fs.readFileSync('frontend/src/utils/publicationValidation.ts', 'utf8'));
const now = Date.parse('2026-11-04T12:00:00Z');
function extract(file, name) {
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  function walk(n) {
    if (ts.isVariableDeclaration(n) && n.name.getText(ast) === name) {
      found = ts.isCallExpression(n.initializer) ? n.initializer.arguments[0].getText(ast) : n.initializer.getText(ast);
    }
    ts.forEachChild(n, walk);
  }
  walk(ast); assert.ok(found, name);
  return vars => compile('exports.fn = ' + found, vars).fn;
}
for (const value of ['', ' ', '0', '0.00', '-1', '-0.1', 'NaN', 'Infinity', 'abc', '1e3', '0.0000000000000000001']) {
  test('rejects invalid principal ' + JSON.stringify(value), () => assert.ok(validation.getPublicationNotionalError(value)));
}
for (const value of ['1', '50', '0.01', '0.000000000000000001']) {
  test('accepts positive representable principal ' + value, () => assert.equal(validation.getPublicationNotionalError(value), ''));
}
test('expiry compares exact submitted UTC timestamp, including equality and one second boundary', () => {
  const end = validation.publicationExpiryTimestamp('2026-11-05');
  assert.equal(end, Date.parse('2026-11-05T00:00:00Z') / 1000);
  assert.equal(validation.getPublicationExpiryError(end, end * 1000 - 1000), '');
  assert.match(validation.getPublicationExpiryError(end, end * 1000), /已到期/);
  assert.match(validation.getPublicationExpiryError(end, end * 1000 + 1000), /已到期/);
  assert.ok(validation.getPublicationExpiryError(NaN, now));
});
test('restored expired draft is blocked even with correctly ordered dates', () => {
  assert.match(validation.validatePublicationDraft({notionalUSDT:'100',endDate:'2026-11-03'}, now), /已到期/);
  assert.equal(validation.validatePublicationDraft({notionalUSDT:'100',endDate:'2026-11-05',refPrice:'7.28'}, now), '');
});
const buyer = 'frontend/src/pages/CreateBuyerRFQ.tsx', seller = 'frontend/src/pages/CreateSellerOrder.tsx';
for (const file of [buyer, seller]) {
  for (const invalid of [{notionalUSDT:'0',endDate:'2099-11-05'}, {notionalUSDT:'-1',endDate:'2099-11-05'}, {notionalUSDT:'50',endDate:'2000-11-03'}]) {
    test(path.basename(file) + ' validation blocks ' + JSON.stringify(invalid), () => {
      const vars = {...validation, form:{...invalid,settlementCurrency:'USDT',sellerType:'open'},
        SETTLEMENT_CURRENCIES:['USDT'],getSettlementCurrencyError:()=>'',
        dateRangeError:'', setFieldErrors:()=>{},setExpanded:()=>{},
        validateFieldErrors:()=>({}),getAssetRequiredError:()=>'',getFirstMarginValidationError:()=>'',
        validateSellerOrderDraft:()=>'', validateMarginFieldErrors:()=>({})};
      assert.ok(extract(file,'validate')(vars)());
    });
  }
  test(path.basename(file) + ' final confirmation does not open on validation failure', () => {
    let opened = false, error = '';
    const fn = extract(file,'requestPublishConfirmation')({setSubmitError:v=>error=v,validateAssetRequiredFields:()=>true,
      validate:()=> '名义本金必须大于 0。',setExpanded:()=>{},setOpenSections:()=>{},getValidationSectionKey:()=> '2',
      setPublishConfirmOpen:v=>opened=v,termsConfirmed:true,confirmed:true});
    fn(); assert.equal(opened,false);assert.match(error,/大于 0/);
  });
  test(path.basename(file) + ' valid funded draft reaches final confirmation', async () => {
    let opened=false;
    await extract(file,'requestPublishConfirmation')({...validation,parseUnits:req('ethers').parseUnits,form:{notionalUSDT:'100',endDate:'2099-11-05',maxPremiumRate:'5',contractStructure:'option'},clampPercent:v=>v,percentInputToBp:()=>0,
      funding:{check:async()=>({})},buildSellerOrderCreateParams:()=>({}),marginAmount:10,isStockAsset:false,getContractAddresses:()=>({USDT:'token'}),TARGET_CHAIN_ID:97,
      setSubmitError:()=>{},validateAssetRequiredFields:()=>true,validate:()=>'',termsConfirmed:true,confirmed:true,setPublishConfirmOpen:v=>opened=v})();
    assert.equal(opened,true);
  });
  test(path.basename(file) + ' expiry while confirmation is open blocks final submit', async () => {
    let created=0,closed=false;
    await extract(file,'handleSubmit')({submitLock:{current:false},setSubmitError:()=>{},validateAssetRequiredFields:()=>true,
      validate:()=> '合约已到期',setExpanded:()=>{},setOpenSections:()=>{},getValidationSectionKey:()=> '2',
      setPublishConfirmOpen:v=>closed=!v,createBuyerRFQ:()=>created++,createSellerOrder:()=>created++})();
    assert.equal(created,0);assert.equal(closed,true);
  });
}
for (const name of ['createBuyerRFQ','createSellerOrder']) {
  test(name + ' compatibility hook rejects invalid params before notification/auth/RPC/approval', async () => {
    let effects=0;
    const fn=extract('frontend/src/hooks/useContracts.ts',name)({setLoading:()=>{},setError:()=>{},...validation,
      getReadableContractError:e=>e.message,account:'0x1',chainId:97,provider:{},
      requireTradingChannel:()=>effects++,getRuntimeContracts:()=>effects++,
      ensureReusableTokenAllowance:()=>effects++});
    for (const params of [{notionalUSDT:0n,expiryTimestamp:4102444800},{notionalUSDT:-1n,expiryTimestamp:4102444800},{notionalUSDT:1n,expiryTimestamp:1}]) {
      await assert.rejects(fn(params), /大于 0|已到期/);
    }
    assert.equal(effects,0);
  });
}
test('both creation hooks revalidate after async preparations and before approvals/send', () => {
  for(const name of ['createBuyerRFQ','createSellerOrder']) {
    const source=extract('frontend/src/hooks/useContracts.ts',name).toString();
    // Inspect the actual hook AST, not the wrapper returned above.
    const text=fs.readFileSync('frontend/src/hooks/useContracts.ts','utf8');
    const part=text.slice(text.indexOf('const '+name+' ='),text.indexOf('const '+name+' =')+14000);
    assert.ok(part.indexOf('assertPublicationParams(params)') < part.indexOf('requireTradingChannel('));
    assert.match(part,/assertPublicationParams\(params\);\s*await ensureReusableTokenAllowance/);
    assert.ok(source);
  }
});
