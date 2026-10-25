import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { calculateHoldingFeeBreakdown, calculateHoldingNetPnl } from '../../frontend/src/utils/holdingPnl.ts';
const require=createRequire(resolve('frontend/package.json'));
const ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const source=readFileSync('frontend/src/components/HoldingFundingDetails.tsx','utf8');
const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const Component=new Function('React','exports',js+';return exports.HoldingFundingDetails;')(React,{});
const buyer='0x1111111111111111111111111111111111111111',seller='0x2222222222222222222222222222222222222222',vault='0x3333333333333333333333333333333333333333';
const hash='0x'+'a'.repeat(64);
const records=[{category:'fee',label:'交易手续费',amount:2,payer:buyer,receiver:vault,txHash:hash,logIndex:1},
 {category:'fee',label:'报价服务费',amount:1,payer:seller,receiver:vault,txHash:hash,logIndex:2},
 {category:'feed',label:'初始喂价',amount:1.5,payer:seller,receiver:vault,txHash:hash,logIndex:3}];
const input={premium:51,escrow:51,released:0,accountingAvailable:true,records,recordsComplete:true};
const render=(side,wallet,extra={})=>{const funds=calculateHoldingFeeBreakdown({...input,side,wallet,...extra});return renderToStaticMarkup(React.createElement(Component,{side,wallet,funds,initialFeedCount:1}));};
const buyerHtml=render('buyer',buyer),sellerHtml=render('seller',seller);
assert.ok(buyerHtml.includes('支付期权费')&&buyerHtml.includes('已锁定')&&buyerHtml.includes('-53 USDT'));
assert.ok(!buyerHtml.includes('报价服务费'));
assert.ok(sellerHtml.includes('收取期权费')&&sellerHtml.includes('待收取')&&sellerHtml.includes('+51 USDT')&&sellerHtml.includes('-1 USDT'));
assert.ok(!sellerHtml.includes('交易手续费')&&!sellerHtml.includes('-53 USDT'));
const paid=render('seller',seller,{escrow:0,released:51,records:[...records,{category:'premium_receipt',label:'到账',amount:51,payer:vault,receiver:seller,txHash:hash,logIndex:4}]});
assert.ok(paid.includes('>已收取<'));
const incomplete=render('seller',seller,{escrow:0,released:51,recordsComplete:false});
assert.ok(incomplete.includes('已释放，到账待核验')&&incomplete.includes('资金流水同步中')&&!incomplete.includes('>已收取<'));
const ledger=JSON.parse(readFileSync('.tmp-deploy/funding-ledger-20261003/live-ledger-216.json','utf8'));
const snapshot=ledger.snapshot;
const liveFunds=side=>calculateHoldingFeeBreakdown({side,wallet:snapshot[side],premium:Number(snapshot.premiumAmount)/1e18,
 escrow:Number(snapshot.premiumEscrowAmount)/1e18,released:Number(snapshot.premiumReleasedAmount)/1e18,accountingAvailable:true,
 records:ledger.records.map(row=>({...row,label:row.feeName,amount:Number(row.amount)/1e18})),recordsComplete:ledger.complete});
for(const side of ['buyer','seller']){
 const funds=liveFunds(side);assert.ok(funds.verified);assert.equal(funds.premium,4.8);
 console.log(JSON.stringify({fixture:'ACTUAL_CHAIN_216',side,premium:funds.premium,state:funds.premiumStatus,feeExpense:funds.feeExpense,feedExpense:funds.feedExpense,netAtZeroFloating:calculateHoldingNetPnl(0,funds)}));
}
const css=readdirSync('.tmp-deploy/funding-ledger-20261003/stage/frontend/dist/assets').find(name=>name.endsWith('.css'));
writeFileSync('.tmp-deploy/funding-ledger-20261003/preview.html',`<!DOCTYPE html><html class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${readFileSync('.tmp-deploy/funding-ledger-20261003/stage/frontend/dist/assets/'+css,'utf8')}</style><body style="background:#070b11;color:#e6edf3"><main style="max-width:1000px;margin:30px auto;display:grid;gap:24px"><h1>资金明细组件验证</h1><h2>买方 51 + 2</h2>${buyerHtml}<h2>卖方 51 - 1</h2>${sellerHtml}<h2>卖方已到账</h2>${paid}<h2>流水同步中</h2>${incomplete}</main></body></html>`);
console.log('ACTUAL_COMPONENT_RENDER_OK: buyer locked 51 + own fees 2; seller receivable 51 - own fee 1; feed separate; confirmed receipt controls collected status.');
