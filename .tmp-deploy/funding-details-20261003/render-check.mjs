import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { calculateHoldingFeeBreakdown } from '../../frontend/src/utils/holdingPnl.ts';
const require = createRequire(resolve('frontend/package.json'));
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = readFileSync('frontend/src/components/HoldingFundingDetails.tsx', 'utf8');
const js = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} }).outputText;
const component = new Function('React', 'exports', js + ';return exports.HoldingFundingDetails;')(React, {});
const buyer = '0x1111111111111111111111111111111111111111';
const seller = '0x2222222222222222222222222222222222222222';
const platform = '0x3333333333333333333333333333333333333333';
const txHash = '0x' + 'a'.repeat(64);
const records = [{ category: 'fee', label: '交易手续费', amount: 2, payer: buyer, receiver: platform, txHash, logIndex: 1 },
  { category: 'fee', label: '报价服务费', amount: 1, payer: seller, receiver: platform, txHash, logIndex: 2 }];
const input = { premium: 51, escrow: 51, released: 0, accountingAvailable: true, records, recordsComplete: true };
const render = (side, wallet, changes = {}) => renderToStaticMarkup(React.createElement(component, { side, wallet, initialFeedCount: 1,
  funds: calculateHoldingFeeBreakdown({ ...input, side, wallet, ...changes }) }));
const buyerHtml = render('buyer', buyer);
const sellerHtml = render('seller', seller);
assert.ok(buyerHtml.includes('支付期权费') && buyerHtml.includes('51 USDT') && buyerHtml.includes('已锁定'));
assert.ok(buyerHtml.includes('-53 USDT') && buyerHtml.includes('支付交易手续费'));
assert.ok(!buyerHtml.includes('报价服务费') && !buyerHtml.includes('订单费用明细'));
assert.ok(sellerHtml.includes('收取期权费') && sellerHtml.includes('待收取') && sellerHtml.includes('+51 USDT'));
assert.ok(sellerHtml.includes('-1 USDT') && !sellerHtml.includes('交易手续费') && !sellerHtml.includes('-53 USDT'));
const incompleteHtml = render('seller', seller, { records: [], recordsComplete: false, escrow: 0, released: 51 });
assert.ok(incompleteHtml.includes('已释放，到账待核验') && incompleteHtml.includes('历史流水未完整接入'));
assert.ok(!incompleteHtml.includes('>已收取<'));
const css = readdirSync('frontend/dist/assets').find(name => name.endsWith('.css'));
writeFileSync('.tmp-deploy/funding-details-20261003/preview.html', `<!DOCTYPE html><html class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${readFileSync('frontend/dist/assets/' + css, 'utf8')}</style><body style="background:#070b11;color:#e6edf3"><main style="max-width:1000px;margin:30px auto;display:grid;gap:24px"><h1>资金明细：真实组件，本地测试数据</h1><h2>买方</h2>${buyerHtml}<h2>卖方</h2>${sellerHtml}<h2>历史流水不完整</h2>${incompleteHtml}</main></body></html>`);
console.log('ACTUAL_COMPONENT_RENDER_OK: buyer 51+2=53; seller +51-1=50; other-wallet fees hidden; arrival unknown stays unknown.');
