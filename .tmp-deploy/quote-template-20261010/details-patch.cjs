const fs=require('fs'),path=require('path'),ts=require('../../frontend/node_modules/typescript');
const file=process.argv[2],original=fs.readFileSync(file,'utf8');let source=original;
source=source.replace("value: formatPercentFromBp(order.marginRate) },","value: formatPercentFromBp(order.marginRate ?? order.minMarginRate) },")
 .replace('[8, 9, 10].includes(getStatusValue(order))','[2, 8, 9, 10].includes(getStatusValue(order))')
 .replace("{ label: '报价时间', value: formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt) },","{ label: '报价时间', value: formatFullDateTime(order.quoteCreatedAt || order.quoteSubmittedAt || order.createdAt).slice(0, 16) },")
 .replace("{ label: '到期时间', value: formatFullDateTime(order.expiryTimestamp) },","{ label: '到期时间', value: formatFullDateTime(order.expiryTimestamp).slice(0, 16) },")
 .replace('const visibleQuoteCapacity = Math.min(5, Math.max(0, quoteCapacity));','const visibleQuoteCapacity = Math.min(5, isBuyerInquiryOrder ? displayQuotes.length : Math.max(0, quoteCapacity));');
source=source.split('\n').map(line=>line.includes('quote-own-heading')?line.replace(/\.replace\([^)]*\)/,'.slice(0, 16)'):line).join('\n');
source=source.replace('const feedEngineProfile = feedEngineProfilesByOrder[orderId];',`const feedEngineProfile = feedEngineProfilesByOrder[orderId];
            const initialFeedLedger = (feeRecordsByOrder[orderId] as (HoldingFeeRecord[] & { ledger?: OrderFundingLedger }) | undefined)?.ledger;
            const initialPriceProof = initialFeedLedger?.events.filter(event => event.source === 'core' && event.name === 'InitialFeedPriceReady'
              && Number(event.args.orderId) === orderId && Number(event.args.timestamp) >= Number(order.matchedAt || 0))
              .sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index)[0];
            const initialPriceSource = initialPriceProof
              ? initialFeedLedger?.events.some(event => event.transactionHash === initialPriceProof.transactionHash && event.source === 'feed') ? 'Feed 协议' : '链上初始价格'
              : '待核验';`)
 .replace('priceSource="待核验" priceTimestamp="--"','priceSource={initialPriceSource} priceTimestamp={initialPriceProof ? formatFullDateTime(Number(initialPriceProof.args.timestamp)) : \'--\'}');
const group=source.indexOf("{ title: '已选报价'");if(group<0)throw Error('Groups not found');
const start=source.lastIndexOf('[',group),end=source.indexOf('].map((group)',group)+1;
source=source.slice(0,start)+"[{ title: '报价记录', selected: false, collapsed: false, quotes: displayQuotes }]"+source.slice(end);
const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let display;
function walk(n){if(ts.isFunctionDeclaration(n)&&n.name?.text==='getDisplayQuotes')display=n;ts.forEachChild(n,walk);}walk(tree);
if(!display)throw Error('Display sorter missing');
const sorter=`function getDisplayQuotes(order: any) {
  const quotes = Array.isArray(order?.quotes) ? order.quotes : [];
  return quotes.slice().sort((a: any, b: any) => Number(a.createdAt || a.timestamp || a.quoteId || 0) - Number(b.createdAt || b.timestamp || b.quoteId || 0));
}`;
source=source.slice(0,display.getStart(tree))+sorter+source.slice(display.end);
const parsed=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
if(parsed.parseDiagnostics.length)throw Error('Generated code did not parse');
const diff=require('diff').createTwoFilesPatch(file,file,original,source,'','',{context:3});
console.log('*** Begin Patch\n*** Update File: '+path.resolve(file).replaceAll('\\','/')+'\n'+diff.slice(diff.indexOf('@@')).replace(/^@@.*@@.*$/gm,'@@')+'*** End Patch');
