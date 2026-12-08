const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('F:/Unstandardized_Products/FeedEngine/feed-engine/node_modules/playwright');
const {renderPanel,order,records}=require('../../test/settlement-feed-currency.test.cjs');
const dir=path.join(__dirname,'modified/frontend'),assets=path.join(dir,'dist/assets');
const css=fs.readdirSync(assets).filter(n=>n.endsWith('.css')).map(n=>fs.readFileSync(path.join(assets,n),'utf8')).join('\n');
const render=renderPanel(path.join(dir,'src/pages/MyOrders.tsx'));
(async()=>{const browser=await chromium.launch({headless:true});const states=[];
 try{const page=await browser.newPage({viewport:{width:1200,height:800}});
  for(const side of ['buyer','seller']){
   await page.setContent(`<!doctype html><html lang="zh-CN" class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="bg-background text-foreground"><main class="p-4">${render(order,side,records)}</main></body></html>`);
   const card=page.getByText('2. 喂价记录',{exact:true}).locator('..');
   assert.equal(await card.getByText('7.73 CNY',{exact:true}).count(),1);assert.equal(await card.getByText('$7.73',{exact:true}).count(),0);
   assert.equal(await page.getByText('1. 订单基本信息',{exact:true}).locator('..').getByText('USDT',{exact:true}).count(),1);
   await card.screenshot({path:path.join(__dirname,side+'-feed-preview.png')});states.push({side,price:'7.73 CNY',settlement:'USDT'});
  }
 }finally{await browser.close();}
 fs.writeFileSync(path.join(__dirname,'visual-verification.json'),JSON.stringify({passed:true,actualPendingSettlementPanel:true,states,chainWrites:0},null,2));
 console.log('BROWSER_OK buyer + seller: 7.73 CNY, no dollar symbol on feed; USDT settlement unchanged');
})().catch(e=>{console.error(e);process.exitCode=1;});
