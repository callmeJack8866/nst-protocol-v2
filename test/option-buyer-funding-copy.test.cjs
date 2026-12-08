const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
const root=process.env.BUYER_FUNDING_COPY_ROOT||'.',relative='frontend/src/pages/CreateBuyerRFQ.tsx',source=fs.readFileSync(path.join(root,relative),'utf8'),ast=ts.createSourceFile(relative,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
function declaration(name,tree=ast){const n=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);return n.getText(tree).replace(/^export (?:default )?/,'');}
const names=['getBuyerFundingCopy','BuyerFundingNotice','PublishConfirmModal','ConfirmPaymentLine','RiskSettlementSummary','ModuleSixField','ModuleSixFeeRow','Row'];
function components(){const vars={React,useState:React.useState,useEffect:()=>{},PublicationReferenceSummary:()=>null,PublicationGasDetails:()=>null,getPublicationReferencePriceError:()=>'',structureLabel:{option:'期权结构',spread:'差价结构',winwin:'共赢结构'},formatMoney:value=>`${value} USDT`,formatNumber:value=>String(value),getFeedRuleLabel:()=> '市价成交',ActionButton:({children,disabled,onClick})=>React.createElement('button',{disabled,onClick},children)};
 const code=ts.transpileModule(names.map(n=>declaration(n)).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
 return new Function(...Object.keys(vars),code+';return {getBuyerFundingCopy,BuyerFundingNotice,PublishConfirmModal,RiskSettlementSummary};')(...Object.values(vars));}
let ui;try{ui=components();}catch(error){if(!process.env.BUYER_FUNDING_COPY_ROOT)throw error;}
const form=structure=>({underlyingName:'农业银行',underlyingCode:'601288',settlementCurrency:'USDT',notionalUSDT:'1000',contractStructure:structure,direction:'call',sellerType:'openSeat',designatedSeller:'',startDate:'2026-11-09',endDate:'2026-11-16',maxPremiumRate:'5',buyerMarginRate:structure==='option'?'0':'10',minMarginRate:'10',exerciseDelay:'1',feedRule:'0',liquidationRule:'none'});
const summary=structure=>({form:form(structure),buyerMaxProfitShareRate:'10',buyerMaxOvernightRate:'0.05',expiryDays:7,premiumCap:50,buyerMarginAmount:structure==='option'?0:100,maxOvernightInterest:1,protocolFee:1,quoteFee:1,previewTotalBudget:structure==='option'?52:152});
function html(component,props){return renderToStaticMarkup(React.createElement(component,props)).replace(/<!--.*?-->/g,'');}
function modal(structure){return html(ui.PublishConfirmModal,{open:true,loading:false,contractStructure:structure,currency:'USDT',notionalAmount:1000,maxPremiumRate:5,premiumCap:50,buyerMarginAmount:structure==='option'?0:100,maxOvernightInterest:1,protocolFee:1,quoteFee:1,totalPayment:structure==='option'?52:152,sellerType:'openSeat',designatedSeller:'',onConfirm:()=>{},onClose:()=>{}});}
test('option buyer copy is structure-aware and shared by overview and publication modal',()=>{assert.ok(ui,'structure-aware funding copy implementation');const copy=ui.getBuyerFundingCopy('option');assert.match(copy.trade,/期权买方无需缴纳保证金/);assert.doesNotMatch(copy.cancel,/买方.*保证金/);});
for(const location of['notice','overview','modal'])test(`option ${location}: no buyer margin lock or refund claim`,()=>{
 assert.ok(ui);const output=location==='notice'?html(ui.BuyerFundingNotice,{contractStructure:'option'}):location==='overview'?html(ui.RiskSettlementSummary,summary('option')):modal('option');
 assert.match(output,/期权买方无需缴纳保证金/);assert.doesNotMatch(output,/买方保证金继续|买方初始保证金全部释放/);assert.match(output,/最高开仓费和协议费预留释放/);assert.match(output,/询价费不退/);
 if(location==='overview'){assert.match(output,/买方初始保证金/);assert.match(output,/无需支付/);}
 if(location==='modal')assert.doesNotMatch(output,/买方初始保证金/);
});
for(const structure of['spread','winwin'])for(const location of['overview','modal'])test(`${structure} ${location}: existing buyer collateral rules stay visible`,()=>{
 assert.ok(ui);const output=location==='overview'?html(ui.RiskSettlementSummary,summary(structure)):modal(structure);
 assert.match(output,/买方初始保证金全部释放/);assert.match(output,/买方保证金继续作为持仓保证金锁定/);assert.doesNotMatch(output,/期权买方无需缴纳保证金/);assert.match(output,/152 USDT/);
});
test('switching structure cannot retain the previous structure funding notice',()=>{assert.ok(ui);for(const structure of['option','spread','option','winwin','option']){const output=html(ui.BuyerFundingNotice,{contractStructure:structure});assert.equal(output.includes('期权买方无需缴纳保证金'),structure==='option');assert.equal(output.includes('买方保证金继续作为持仓保证金锁定'),structure!=='option');}});
test('all three overview branches pass contract structure to the notice and help distinguishes margin responsibilities',()=>{
 assert.equal((source.match(/<BuyerFundingNotice contractStructure=\{form.contractStructure\} \/>/g)||[]).length,3);
 assert.match(declaration('BuyerRfqHelpModal'),/期权买方无需缴纳保证金；差价结构、共赢结构按约定锁定买方初始保证金/);
});
test('publication payload and funding calculations are preserved while the balance gate is added',()=>{
 const before=fs.readFileSync('.tmp-deploy/option-buyer-funding-copy-20261108/original/'+relative,'utf8'),tree=ts.createSourceFile(relative,before,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const payload=text=>text.slice(text.indexOf('const receipt = await createBuyerRFQ({'),text.indexOf('const transaction = parseOrderCreationTransaction(receipt);'));
 assert.equal(payload(declaration('CreateBuyerRFQ')),payload(declaration('CreateBuyerRFQ',tree)));
 const formula=text=>text.slice(text.indexOf('const publishFunding = useMemo('),text.indexOf('const premiumCap ='));
 assert.equal(formula(declaration('CreateBuyerRFQ')),formula(declaration('CreateBuyerRFQ',tree)));
});
