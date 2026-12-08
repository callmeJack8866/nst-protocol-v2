const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{parseEther,formatUnits,ZeroAddress}=req('ethers');
const bundle=(source,syntax)=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:syntax}}).outputText;
const meta={exports:{}};
new Function('module','exports',bundle(fs.readFileSync('frontend/src/utils/underlyingPrice.ts','utf8')))(meta,meta.exports);

function renderPanel(file) {
  const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const names=['toNumber','formatMoney','formatFeedPrice','getSettlementCurrencyLabel','SnapshotLine','HoldingInfoPanel','getOrderSide',
    'getEffectiveFeedPrice','calculateSettlementPreview','getSettlementFeeTotal','getActualPlatformFees','calculatePendingSettlementLedger','PendingSettlementPanel'];
  const raw=names.map(name=>{const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);return n.getText(ast);}).join('\n');
  const deps={React,formatUnits,ZERO_ADDRESS:ZeroAddress,...meta.exports,TARGET_CHAIN_ID:97,getContractAddresses:()=>({USDT:ZeroAddress}),
    FEED_TYPE:{FINAL:2},formatDate:()=> '11月20日 05:02',formatCountdownToTimestamp:()=> '00:09:00',formatShortAddress:()=> '0x•••',
    getFeedTypeText:()=> '行权最终喂价',getFeedNodeText:()=> '1/1',getFeedSourceText:()=> 'FeedProtocol',getFeedRuleLabel:()=> 'FeedProtocol',getFeedStatusText:()=> '喂价成功',
    getLatestSuccessfulFeedRecord:records=>records.find(r=>r.finalized),getLatestFeedRecord:records=>records[0],getContractStructureLabel:()=> '期权结构',
    isSameAddress:(a,b)=>a===b,ActionButton:({children,disabled})=>React.createElement('button',{disabled},children)};
  const Panel=new Function(...Object.keys(deps),bundle(raw,ts.JsxEmit.React)+'\nreturn PendingSettlementPanel;')(...Object.values(deps));
  return (order, account, feedRecords)=>renderToStaticMarkup(React.createElement(Panel,{order,account,feedRecords,feeRecords:[],currentTime:1790000010,busy:false,confirmation:{configured:true,buyerConfirmed:false,sellerConfirmed:false,bothConfirmed:false}}));
}

const order={orderId:255,buyer:'buyer',seller:'seller',underlyingName:'农业银行',underlyingCode:'601288',market:'上交所',country:'中国大陆',
  settlementCurrency:'USDT',contractStructure:0,notionalUSDT:parseEther('100'),strikePrice:parseEther('7.28'),lastFeedPrice:parseEther('7.73'),
  exists:true,direction:0,buyerCurrentMargin:0n,currentMargin:parseEther('10'),premiumAmount:parseEther('5'),arbitrationWindow:600,matchedAt:1790000000};
const records=[{requestId:1870,feedType:2,createdAt:1790000000,finalized:true,finalPrice:parseEther('7.73')}];
function field(html,name){const match=html.match(new RegExp(`>${name}<\\/span><span[^>]*>([^<]*)<\\/span>`));assert.ok(match,name);return match[1];}

if(require.main===module){
  const {test}=require('node:test');
  const render=renderPanel(process.env.SETTLEMENT_SOURCE||'frontend/src/pages/MyOrders.tsx');
  if(process.argv.includes('--baseline')){
    for(const role of ['buyer','seller']){const html=render(order,role,records);assert.equal(field(html,'标的成交价格'),'7.28 CNY');assert.equal(field(html,'喂价值'),'$7.73');assert.equal(field(html,'结算币种'),'USDT');}
    console.log('BASELINE_CONFIRMED #255 buyer/seller feed $7.73 versus CNY underlying and USDT settlement');
  } else {
    for(const [role,label] of [['buyer','买方'],['seller','卖方']])test(`#255 ${role} actual pending settlement panel: 7.73 CNY; USDT settlements and money stay unchanged`,()=>{
      const html=render(order,role,records);assert.ok(html.includes(`我的身份：${label}`));assert.ok(html.includes('2. 喂价记录'));
      assert.equal(field(html,'标的成交价格'),'7.28 CNY');assert.equal(field(html,'喂价值'),'7.73 CNY');
      assert.equal(field(html,'结算币种'),'USDT');assert.equal(field(html,'名义本金'),'$100');assert.equal(field(html,'卖方保证金'),'$10');
      if(process.env.SETTLEMENT_BASELINE){const old=renderPanel(process.env.SETTLEMENT_BASELINE)(order,role,records);assert.equal(html,old.replace('$7.73','7.73 CNY'));}
    });
    test('a different market uses its recorded quote currency, and unavailable prices are not shown as $0',()=>{
      assert.equal(field(render({...order,market:'港交所',country:'中国香港'},'seller',records),'喂价值'),'7.73 HKD');
      assert.equal(field(render({...order,market:'NASDAQ',country:'美国'},'buyer',records),'喂价值'),'7.73 USD');
      assert.equal(field(render({...order,lastFeedPrice:0n,strikePrice:0n},'buyer',[]),'喂价值'),'等待 Feed 回传');
    });
  }
}
module.exports={renderPanel,order,records,field};
