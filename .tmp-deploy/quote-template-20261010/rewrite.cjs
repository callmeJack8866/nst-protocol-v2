const fs=require('fs'),path=require('path');
const ts=require('../../frontend/node_modules/typescript');
const file=process.argv[2],source=fs.readFileSync(file,'utf8');
const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX), edits=[];
const children=n=>n.children.filter(ts.isJsxElement);
const content=n=>n.children.map(x=>source.slice(x.pos,x.end)).join('').trim();
const tag=n=>n.openingElement?.tagName.getText(n.getSourceFile());
const unwrap=n=>{while(ts.isParenthesizedExpression(n))n=n.expression;return n;};
const add=(n,text)=>edits.push({start:n.getStart(tree),end:n.end,text});
function walk(n,fn){fn(n);ts.forEachChild(n,c=>walk(c,fn));}
let expression;
walk(tree,n=>{if(ts.isJsxAttribute(n)&&n.name.getText(tree)==='title'&&n.initializer&&ts.isJsxExpression(n.initializer)&&n.initializer.expression?.getText(tree).startsWith('order.sellerQuotePending ?'))expression=n.initializer.expression;});
if(!expression)throw Error('Pretrade header not found');
let conditional=expression;
for(let i=0;i<3;i++){
 const branch=unwrap(conditional.whenTrue), row=children(branch)[0], meta=children(row)[0], actions=children(row)[1], fields=children(meta);
 if(fields.length!==5||!actions)throw Error('Unexpected header shape');
 let number=content(fields[1]), tags=content(fields[2]);
 if(i===0){number=number.replace('getMyOrderNumberText(orderId, true)','getMyOrderNumberText(orderId, false)');
  tags=tags.replace('getMyOrderTypeLabel(order, true)','getMyOrderTypeLabel(order, false)')
   .replace("activeSellerQuoteExpired ? '已过期' : sellerQuoteStatusLabel","activeSellerQuoteExpired ? '已过期' : (Number(order.quoteStatus ?? 0) <= 1 ? '报价中' : sellerQuoteStatusLabel)")
   .replace(/<span className="text-muted-foreground">报价容量 \{visibleQuoteCapacity\}\/5<\/span>/,'');
 }
 if(i===1)tags=tags.replace('{buyerInquiryStatusLabel}',"{openOrderExpired ? '已过期' : '询价中'}").replace('<span className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-amber-300">','<span title={buyerInquiryStatusLabel} className="rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-amber-300">');
 const toggle=i!==1?'<QuoteCardToggle expanded={quoteCardExpanded} onToggle={() => setCollapsedQuoteCardIds((prev) => ({ ...prev, [quoteCardKey]: !prev[quoteCardKey] }))} />':'';
 add(branch,`<QuoteOrderHeading title={<>${content(fields[0])}</>} number={<>${number}</>} tags={<>${tags}</>}
 created={<>创建时间 {formatFullDateTime(order.createdAt)}（北京时间 UTC+8）</>} market={<>${content(fields[4])}</>}
 actions={<>${content(actions)}${toggle}</>} />`);
 conditional=unwrap(conditional.whenFalse);
}
// Exact generated expressions must preserve the JSX embedded expressions.
// Remove progress panels only from quote detail modules; preserve holding flows.
walk(tree,n=>{if(ts.isJsxElement(n)&&tag(n)==='QuoteCardDetails'){
 for(const child of n.children){
  if(ts.isJsxSelfClosingElement(child)&&child.tagName.getText(tree)==='OrderProgressPanel')add(child,'');
  if(ts.isJsxElement(child)&&tag(child)==='div'&&child.getText(tree).includes('>参数对比<'))add(child,`{sellerQuoteDetailsOpen ? (${child.getText(tree)}) : null}`);
 }
}});
let result=source;
for(const edit of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,edit.start)+edit.text+result.slice(edit.end);
result=result.replace("import { QuoteConditionRow, QuoteTradeInfo, QuoteRecordsGroup, QuoteIcon, QuoteCardDetails, QuoteCardToggle }", "import { QuoteConditionRow, QuoteTradeInfo, QuoteRecordsGroup, QuoteIcon, QuoteCardDetails, QuoteCardToggle, QuoteSellerTerms }")
 .replace("import { OrderProgressPanel }", "import { QuoteOrderHeading } from '../components/QuoteOrderHeading';\nimport { OrderProgressPanel }")
 .replace('!quotingCard ? <OrderProgressPanel','!quotingCard && !isBuyerInquiryOrder ? <OrderProgressPanel')
 .replace(/action=\{quotingCard \? <QuoteCardToggle[^\n]+\} \/> : null\}/,'action={null}')
 .replace('className="mx-auto max-w-6xl space-y-6"', 'className={`mx-auto max-w-6xl space-y-6 ${statusFilter === \'rfq\' || statusFilter === \'quote\' ? \'my-orders-template\' : \'\'}`}')
 .replace('{acceptProgress && <div role="status" aria-live="polite" className="sticky top-20 z-50', '{acceptProgress && (workingOrderId !== null || acceptRetry) && <div role="status" aria-live="polite" className="')
 .replace('我的订单 — › {activeStatusLabel}','我的订单 → {activeStatusLabel}')
 .replace('<span>我的报价</span><small>{sellerQuoteExpanded', '<span className="quote-own-heading">我方报价（卖方）<small>我方报价时间：{formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt).replace(/:\\d{2}$/, \'\')}</small></span><small><span className="quote-own-decision">{Number(order.quoteStatus ?? 0) === 1 ? \'买方已处理 · 选择成交\' : Number(order.quoteStatus ?? 0) === 2 ? \'买方已处理 · 已拒绝\' : \'\'}</span>{sellerQuoteExpanded')
 .replace("{sellerQuoteExpanded ? '收起报价详情' : '查看报价详情'}",'')
 .replace('查看报价及已失效记录','查看已失效报价记录').replace('收起报价记录','查看已失效报价记录');
// A second parse lets us replace seller terms without fragile text offsets.
const parsed=ts.createSourceFile(file,result,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX), bodyEdits=[];
walk(parsed,n=>{
 if(ts.isJsxSelfClosingElement(n)&&n.tagName.getText(parsed)==='QuoteConditionRow'&&n.getText(parsed).includes('title={`我的报价 ·')){
  bodyEdits.push({start:n.getStart(parsed),end:n.end,text:'<QuoteSellerTerms items={getSubmittedSellerQuoteSummaryItems(order)} action={<button type="button" onClick={() => setSellerQuoteDetailOpenIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }))}>{sellerQuoteDetailsOpen ? \'收起参数详情\' : \'更改参数详情\'}</button>} />'});
 }
 if(ts.isJsxElement(n)&&tag(n)==='QuoteTradeInfo'&&n.getText(parsed).includes('seller="我的报价"')){
  let text=n.getText(parsed).replace('seller="我的报价"','seller="买方已选择成交" currencyLabel="标的币种" priceSource="待核验" priceTimestamp="--"')
   .replace('feedStatus={sellerQuoteLifecycle.feedStatus}',"feedStatus={sellerQuoteLifecycle.sellerDecisionReady ? '待我方确认' : sellerQuoteLifecycle.feedStatus}");
  const node=children(n).find(c=>tag(c)==='div'&&children(c).filter(x=>tag(x)==='ActionButton').length===2);
  if(node){const buttons=children(node); const first=buttons[0].getText(parsed),second=buttons[1].getText(parsed);text=text.replace(first+'\n                        '+second,second+'\n                        '+first);}
  bodyEdits.push({start:n.getStart(parsed),end:n.end,text});
 }
});
for(const edit of bodyEdits.sort((a,b)=>b.start-a.start))result=result.slice(0,edit.start)+edit.text+result.slice(edit.end);
const final=ts.createSourceFile(file,result,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
if(final.parseDiagnostics.length)throw Error(final.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')).join('; '));
const patch=require('diff').createTwoFilesPatch(file,file,source,result,'','',{context:3});
const body=patch.slice(patch.indexOf('@@')).replace(/^@@.*@@.*$/gm,'@@');
console.log('*** Begin Patch\n*** Update File: '+path.resolve(file).replaceAll('\\','/')+'\n'+body+'*** End Patch');
