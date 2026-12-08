const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('F:/Unstandardized_Products/FeedEngine/feed-engine/node_modules/playwright');
const {renderScale,fixture}=require('../../test/margin-risk-scale.test.cjs');
const cssDir=path.join(__dirname,'modified/frontend/dist/assets'),css=fs.readdirSync(cssDir).filter(n=>n.endsWith('.css')).map(n=>fs.readFileSync(path.join(cssDir,n),'utf8')).join('\n');
const rows=[];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
   const page=await browser.newPage();
   for (const width of [320,390,600]) {
     await page.setViewportSize({width,height:380});
     const html=renderScale(fixture,path.join(__dirname,'modified/frontend/src/pages/MyOrders.tsx'));
     await page.setContent(`<!doctype html><html class="dark" lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body class="bg-background text-foreground"><main class="p-2"><section class="rounded-2xl border border-border bg-card p-4" data-sample><h2 class="text-base font-semibold">对方保证金（卖方）</h2><div class="mt-4 text-xs text-muted-foreground">已锁定保证金</div><div class="text-2xl font-bold">40.00 USDT</div><div class="mt-3 text-xs text-muted-foreground">风险保证金率（已计入浮动盈亏）</div><div class="text-2xl font-bold text-emerald-300">23.87%</div>${html}</section></main></body></html>`);
     const positions=await page.evaluate(()=>{
       const box=s=>document.querySelector(s).getBoundingClientRect(),center=r=>(r.left+r.right)/2;
       return {dot:center(box('[data-margin-scale-point=current]')),initialDot:center(box('[data-margin-scale-point=initial]')),fill:box('[data-margin-scale-fill]').right,
          currentLabel:center(box('[data-margin-scale-label=current]')),initialLabel:center(box('[data-margin-scale-label=initial]')),xOverflow:document.documentElement.scrollWidth>innerWidth};
     });
     assert.ok(positions.dot<positions.initialDot);assert.ok(positions.currentLabel<positions.initialLabel);
     assert.ok(Math.abs(positions.fill-positions.dot)<0.6);assert.equal(positions.xOverflow,false);
     rows.push({width,...positions});
     if(width===390)await page.locator('[data-sample]').screenshot({path:path.join(__dirname,'margin-scale-preview.png')});
   }
 } finally {await browser.close();}
 fs.writeFileSync(path.join(__dirname,'visual-verification.json'),JSON.stringify({passed:true,fixture,actualScaleComponent:true,rows},null,2));
 console.log('BROWSER_OK 320/390/600px; 23.87% before 40.00%; fill ends at current dot');
})().catch(e=>{console.error(e);process.exitCode=1;});
