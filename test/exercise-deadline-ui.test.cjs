const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server');
const prefix=process.env.EXERCISE_UI_ROOT||'';
const m={exports:{}},jsx=fs.readFileSync(prefix+'frontend/src/components/TradeAlerts.tsx','utf8');
const code=ts.transpileModule(jsx,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
new Function('require','module','exports',code)(name=>['../context/WalletContext','../services/tradeAlerts','./UI'].includes(name)?{}:req(name),m,m.exports);
const render=deadline=>renderToStaticMarkup(React.createElement(m.exports.OrderAlertRecords,{recordedAt:'2026-11-20T06:07:00Z',records:[{kind:'exercise',deadlineType:'seller_exercise_feed',title:'买方行权申请已提交',state:'completed',deadline,recipient:'self',deliveries:['email','telegram'].map(kind=>({kind,phase:'initial',state:'sent'}))}]}));
test('the historical #255 card labels the exact Beijing deadline separately from sync time and channel receipts',()=>{
 const html=render('2026-11-19T21:01:32Z');assert.match(html,/卖方发起行权喂价截止时间：2026-11-20 05:01:32（北京时间）/);
 assert.match(html,/链上同步记录时间/);assert.match(html,/邮箱 · 首次提醒：发送已确认/);assert.match(html,/TG · 首次提醒：发送已确认/);assert.match(html,/待办已结束/);
 assert.doesNotMatch(html,/11-27|08:10/);assert.match(render(null),/卖方发起行权喂价截止时间：待核验/);
});
test('the order exercise time record uses the same explicit field name',()=>{
 const page=fs.readFileSync(prefix+'frontend/src/pages/MyOrders.tsx','utf8');assert.match(page,/卖方发起行权喂价截止时间<\/span>.*formatFullDateTime\(quoteDeadline\)/);
});
