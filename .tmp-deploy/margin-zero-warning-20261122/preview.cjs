const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const root=path.resolve(__dirname,'../..'),req=createRequire(path.join(root,'frontend/package.json')),esbuild=req('esbuild');
const {chromium}=require('F:/Unstandardized_Products/FeedEngine/feed-engine/node_modules/playwright');
const {modalSource,fixture}=require('../../test/margin-zero-warning.test.cjs');
const front=path.join(__dirname,'modified/frontend'),assets=path.join(front,'dist/assets'),css=fs.readdirSync(assets).filter(n=>n.endsWith('.css')).map(n=>fs.readFileSync(path.join(assets,n),'utf8')).join('\n');
const contents=`
  import React from 'react'; import {createRoot} from 'react-dom/client'; import {parseUnits,formatUnits} from 'ethers';
  window.submissions=0;
  function Demo(){
    const [marginAmount,setMarginAmount]=React.useState('3');
    const required='3', marginTargetLoading=false, handleMarginSubmit=()=>window.submissions++;
    ${fixture}
    ${modalSource(path.join(front,'src/pages/MyOrders.tsx'))}
  }
  createRoot(document.getElementById('root')).render(<Demo />);
`;
const script=esbuild.buildSync({stdin:{contents,loader:'tsx',resolveDir:front},bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}}).outputFiles[0].text;
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:580}});
  await page.setContent(`<!doctype html><html lang="zh-CN" class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="bg-background text-foreground"><main class="mx-auto max-w-md p-4" id="root"></main></body></html>`);
  await page.addScriptTag({content:script});
  const input=page.getByRole('textbox'),submit=page.getByRole('button',{name:'确认提交'}),warning=page.getByRole('alert');
  const rows=[];
  for(const [value,warn,disabled] of [['0',true,true],['2.99',true,true],['',false,true],['3',false,false],['3.01',false,false]]){
    await input.fill(value);
    await page.waitForFunction(({warn,disabled})=>Boolean(document.querySelector('[role=alert]'))===warn && [...document.querySelectorAll('button')].find(el=>el.textContent==='确认提交')?.disabled===disabled,{warn,disabled});
    assert.equal(await warning.count(),Number(warn));assert.equal(await submit.isDisabled(),disabled);
    if(warn)assert.match(await warning.textContent(),/请至少追加 3\.0 USDT/);
    if(value==='0')await page.screenshot({path:path.join(__dirname,'topup-zero-preview.png')});
    rows.push({value,warn,disabled});
  }
  assert.equal(await page.evaluate(()=>window.submissions),0);
  fs.writeFileSync(path.join(__dirname,'visual-verification.json'),JSON.stringify({passed:true,actualModalMarkup:true,rows,submissions:0},null,2));
  console.log('BROWSER_OK 0/2.99 warn and block; empty silently blocks; 3/3.01 clear warning; no submit');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
