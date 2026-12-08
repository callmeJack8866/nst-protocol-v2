const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),{parseEther,formatUnits,ZeroAddress,Interface}=req('ethers');
const bundle=(source,syntax)=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:syntax}}).outputText;
const meta={exports:{}};
new Function('module','exports',bundle(fs.readFileSync('frontend/src/utils/underlyingPrice.ts','utf8')))(meta,meta.exports);
const proofRoot=process.env.SETTLEMENT_PROOF_ROOT||'.',helperPath='frontend/src/utils/settlementFeedEvidence.ts',proof={exports:{}};
new Function('module','exports','require',bundle(fs.readFileSync(path.join(proofRoot,helperPath),'utf8')))(proof,proof.exports,
  name=>name==='../contracts/config'?{getChainConfig:()=>({chainId:97}),getContractAddresses:()=>({})}:req(name));

function renderPanel(file) {
  const ast=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const names=['toNumber','formatMoney','formatFeedPrice','getSettlementCurrencyLabel','SnapshotLine','HoldingInfoPanel','getOrderSide',
    'getEffectiveFeedPrice','calculateSettlementPreview','getSettlementFeeTotal','getActualPlatformFees','calculatePendingSettlementLedger','PendingSettlementPanel'];
  const raw=names.map(name=>{const n=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);assert.ok(n,name);return n.getText(ast);}).join('\n');
  let evidence={}, index=0;
  const deps={React,formatUnits,ZERO_ADDRESS:ZeroAddress,...meta.exports,...proof.exports,TARGET_CHAIN_ID:97,getContractAddresses:()=>({USDT:ZeroAddress}),
    getTargetChainConfig:()=>({blockExplorer:'https://testnet.bscscan.com'}),useState:()=>[index++===0?evidence.nodes:evidence.receipt,()=>{}],useEffect:()=>{},
    FEED_TYPE:{FINAL:2},formatDate:()=> '11月20日 05:02',formatCountdownToTimestamp:()=> '00:09:00',formatShortAddress:()=> '0x•••',
    getFeedTypeText:()=> '行权最终喂价',getFeedNodeText:r=>`${r.submittedCount}/${r.totalFeeders}`,getFeedSourceText:()=> 'FeedProtocol',getFeedRuleLabel:()=> 'FeedProtocol',getFeedStatusText:()=> '喂价成功',
    getLatestSuccessfulFeedRecord:records=>records.find(r=>r.finalized),getLatestFeedRecord:records=>records[0],getContractStructureLabel:()=> '期权结构',
    isSameAddress:(a,b)=>a===b,ActionButton:({children,disabled})=>React.createElement('button',{disabled},children)};
  const Panel=new Function(...Object.keys(deps),bundle(raw,ts.JsxEmit.React)+'\nreturn PendingSettlementPanel;')(...Object.values(deps));
  return (order, account, feedRecords, opts={})=>{evidence=opts;index=0;return renderToStaticMarkup(React.createElement(Panel,{order,account,feedRecords,feeRecords:Object.assign([],{ledger:opts.ledger}),currentTime:1790000010,busy:false,confirmation:{configured:true,buyerConfirmed:false,sellerConfirmed:false,bothConfirmed:false}}));};
}

const order={orderId:255,buyer:'buyer',seller:'seller',underlyingName:'农业银行',underlyingCode:'601288',market:'上交所',country:'中国大陆',
  settlementCurrency:'USDT',contractStructure:0,notionalUSDT:parseEther('100'),strikePrice:parseEther('7.28'),lastFeedPrice:parseEther('7.73'),
  exists:true,direction:0,buyerCurrentMargin:0n,currentMargin:parseEther('10'),premiumAmount:parseEther('5'),arbitrationWindow:600,matchedAt:1790000000};
const records=[{source:'normal',requestId:1870,feedType:2,createdAt:1790000000,finalized:true,finalPrice:parseEther('7.73'),submittedCount:0,totalFeeders:1}];
function field(html,name){const match=html.match(new RegExp(`>${name}<\\/span><span[^>]*>([^<]*)<\\/span>`));assert.ok(match,name);return match[1];}

if(require.main===module){
  const {test}=require('node:test');
  const render=renderPanel(process.env.SETTLEMENT_SOURCE||'frontend/src/pages/MyOrders.tsx');
  if(process.argv.includes('--baseline-proof')){
    const html=render(order,'buyer',records);
    assert.equal(field(html,'喂价员'),'0/1');assert.equal(field(html,'交易哈希'),'待 indexer 归集');
    console.log('BASELINE_CONFIRMED: completed 7.73 CNY final feed displays raw native 0/1 and no receipt link');
  } else if(process.argv.includes('--baseline')){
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
    test('an unknown external node count or hash is pending, not fabricated; native positive counts are preserved',()=>{
      const html=render(order,'buyer',records);assert.equal(field(html,'喂价员'),'待同步');assert.equal(field(html,'交易哈希'),'待同步');
      assert.equal(field(render(order,'seller',[{...records[0],submittedCount:2,totalFeeders:3}]),'喂价员'),'2/3');
      assert.equal(field(render(order,'seller',[{...records[0],feedType:0,submittedCount:1}]),'喂价员'),'待同步');
      assert.equal(field(render(order,'buyer',records,{nodes:{key:'97:257:1875:7730000000000000000',text:'1/1'}}),'喂价员'),'待同步');
    });
    test('exact #255 and #257 matches render 1/1 and the confirmed transaction for both trade roles',()=>{
      const verified=require(path.resolve('.tmp-deploy/settlement-feed-proof-20261201/chain-evidence.json'));
      for(const r of verified.records)for(const role of ['buyer','seller']){
        const identity={orderId:r.orderId,requestId:r.requestId,priceRaw:r.priceRaw}, key=`97:${r.orderId}:${r.requestId}:${r.priceRaw}`;
        const profile={...r.profile,sourceProtocol:'NST',externalOrderId:String(r.orderId),externalRequestId:String(r.requestId)};
        const result={settled:true,result:{orderId:profile.id,externalOrderId:profile.externalOrderId,externalRequestId:profile.externalRequestId,consensusPrice:r.price,submissions:[{feederId:'valid-node',price:r.price,isValid:true}]}};
        assert.equal(r.profile.validNodes,1);
        assert.equal(proof.exports.matchSettlementFeedProfile([profile],identity),profile);
        assert.equal(proof.exports.countSettledFeedNodes(result,profile,identity),'1/1');
        const ledger={chainId:97,orderId:r.orderId,events:r.ledgerEvents};
        assert.equal(proof.exports.settlementFeedReceiptCandidate(ledger,97,identity,r.settledAt),r.txHash);
        const html=render({...order,orderId:r.orderId,settledAt:r.settledAt},role,[{...records[0],requestId:r.requestId}],{ledger,nodes:{key,text:'1/1'},receipt:{key:key+':'+r.txHash,hash:r.txHash}});
        assert.equal(field(html,'喂价员'),'1/1');assert.equal(field(html,'喂价值'),'7.73 CNY');
        assert.ok(html.includes('https://testnet.bscscan.com/tx/'+r.txHash));
      }
    });
    test('wrong task, duplicate/invalid reveals, receipt impostors and wrong price cannot be used as evidence',()=>{
      const feed={orderId:255,requestId:1870,priceRaw:parseEther('7.73').toString()};
      const profile={id:'p',sourceProtocol:'NST',externalOrderId:'255',externalRequestId:'1870',status:'SETTLED',feedType:'SETTLEMENT',finalPrice:7.73,requiredFeeders:3};
      const result={settled:true,result:{orderId:'p',externalOrderId:'255',externalRequestId:'1870',consensusPrice:7.73,
        submissions:[{feederId:'a',price:7.73,isValid:true},{feederId:'a',price:7.73,isValid:true},{feederId:'b',price:7.73,isValid:false},{feederId:'c',price:0,isValid:true}]}};
      assert.equal(proof.exports.countSettledFeedNodes(result,profile,feed),'1/3');
      assert.equal(proof.exports.countSettledFeedNodes({...result,result:{...result.result,externalRequestId:'1875'}},profile,feed),null);
      assert.equal(proof.exports.matchSettlementFeedProfile([{...profile,feedType:'INITIAL'}],feed),undefined);
      assert.equal(proof.exports.matchSettlementFeedProfile([profile,{...profile,id:'duplicate'}],feed),undefined);
      const hash='0x'+'b'.repeat(64), address='0x'+'a'.repeat(40), iface=new Interface(['event FeedFinalized(uint256 indexed requestId,uint256 finalPrice,uint256 timestamp)']);
      const log={address,...iface.encodeEventLog('FeedFinalized',[1870,feed.priceRaw,100])}, receipt={status:1,hash,logs:[log]};
      assert.ok(proof.exports.verifiesSettlementFeedReceipt(receipt,hash,address,feed));
      for(const item of [{...receipt,status:0},{...receipt,hash:'x'},{...receipt,logs:[{...log,address:ZeroAddress}]},null])
        assert.equal(proof.exports.verifiesSettlementFeedReceipt(item,hash,address,feed),false);
      assert.equal(proof.exports.verifiesSettlementFeedReceipt(receipt,hash,address,{...feed,priceRaw:'8'}),false);
    });
  }
}
module.exports={renderPanel,order,records,field};
