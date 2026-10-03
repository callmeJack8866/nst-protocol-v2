import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { getMarginCountdown } from '../../frontend/src/utils/marginCountdown.ts';
const require = createRequire(resolve('frontend/package.json'));
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const source = readFileSync('frontend/src/pages/MyOrders.tsx', 'utf8');
const ast = ts.createSourceFile('MyOrders.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['HoldingPortfolioSummary', 'HoldingContractSummary', 'MarginCallProgress'];
const selected = ast.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text)).map(n => n.getText(ast)).join('\n');
const js = ts.transpileModule(selected, {compilerOptions:{jsx:ts.JsxEmit.React, target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS}}).outputText;
const h = React.createElement;
const dep = {
  React, getMarginCountdown,
  SectionCard: ({children,className=''}) => h('div',{className:'nst-card rounded-xl border '+className},children),
  ActionButton: ({children,onClick}) => h('button',{onClick,className:'rounded-lg border px-3 py-2 text-xs'},children),
  Link: ({children,to,...rest}) => h('a',{href:to,...rest},children),
  NstSelect: ({options}) => h('select',{className:'rounded-lg border bg-card p-2 text-sm'},options.map(o=>h('option',{key:o.value},o.label))),
  getOrderSide: ()=>'seller', calculatePnL: o=>o.pnl,
  getHoldingState: ()=>({label:'正常',tone:'text-emerald-300',category:'normal'}),
  getDirectionLabel: ()=>'看涨 Call', getContractStructureLabel: ()=>'期权结构',
  getSettlementCurrencyLabel: ()=>'USDT',
  formatFullDateTime: v=>new Date(Number(v)*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),
  formatFeedPrice: v=>`${v} CNY`,
};
const components = new Function(...Object.keys(dep), js+';return {HoldingPortfolioSummary,HoldingContractSummary,MarginCallProgress};')(...Object.values(dep));
const orders=[{orderId:199,underlyingName:'贵州茅台',underlyingCode:'600519',strikePrice:7,lastFeedPrice:7,expiryTimestamp:1789689600,pnl:{floating:0,net:50}},{orderId:186,underlyingName:'金田股份',underlyingCode:'601609',pnl:{floating:-2,net:45}}];
const now=1800000000;
const snapshot={mySide:{side:'seller',roleLabel:'卖方',identityLabel:'我方',riskStatus:'normal',riskStatusText:'正常',deadline:0},counterSide:{side:'buyer',roleLabel:'买方',identityLabel:'对方',riskStatus:'margin_call',riskStatusText:'追保中',deadline:now+7122}};
const markup=renderToStaticMarkup(h('main',{className:'mx-auto max-w-7xl p-6'},h('h1',{className:'mb-6 text-2xl font-bold'},'我的订单 → 持仓中'),h('div',{className:'grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]'},h('aside',null,h(components.HoldingPortfolioSummary,{orders,selectedOrderId:199,holdingFilter:'all',compact:false,onFilterChange(){},onSelectOrder(){},onToggleCompact(){}})),h('article',{className:'min-w-0 space-y-4 rounded-xl border p-5'},h('header',{className:'space-y-2'},h('h2',{className:'text-lg font-semibold'},'贵州茅台（600519）'),h('p',null,'卖单 199 · #S-00199 · 期权结构 · 持仓中'),h('p',{className:'text-sm text-muted-foreground'},'创建时间 2026/09/11 16:54:35（UTC+8）')),h(components.HoldingContractSummary,{order:orders[0],pnl:orders[0].pnl}),h('h2',{className:'text-lg font-semibold'},'保证金总览'),h(components.MarginCallProgress,{snapshot,currentTime:now})))));
if(!markup.includes('01:58:42') || !markup.includes('aria-pressed="true"')) throw new Error('Rendered state missing');
const summary=renderToStaticMarkup(h(components.HoldingContractSummary,{order:orders[0],pnl:orders[0].pnl}));
if(summary.includes('订单编号')||summary.includes('订单提交时间')||summary.includes('贵州茅台')) throw new Error('Duplicate header remains');
const cssFile=readdirSync('frontend/dist/assets').find(n=>n.endsWith('.css'));
writeFileSync('.tmp-deploy/holdings-layout-backup/preview.html',`<!DOCTYPE html><html class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${readFileSync('frontend/dist/assets/'+cssFile,'utf8')}</style><body style="background:#070b11;color:#e6edf3">${markup}</body></html>`);
console.log('Rendered actual components: sidebar selection, countdown 01:58:42 and summary deduplication PASS');
