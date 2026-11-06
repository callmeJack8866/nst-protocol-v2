const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const remote=path.resolve(__dirname,'../https-ip-20261025'),previous=path.resolve(__dirname,'../publication-validation-20261104');
const adapt=s=>s.replaceAll('test/publication-validation.test.cjs','test/margin-overview-alert.test.cjs').replaceAll('publication-validation','margin-overview').replaceAll('PUBLICATION_VALIDATION','MARGIN_OVERVIEW');
for(const name of['deploy','rollback']){const target=path.join(remote,name+'-margin-overview.sh');assert.ok(!fs.existsSync(target));fs.writeFileSync(target,adapt(fs.readFileSync(path.join(remote,name+'-publication-validation.sh'),'utf8')));}
fs.writeFileSync(path.join(__dirname,'rollback.bat'),adapt(fs.readFileSync(path.join(previous,'rollback.bat'),'utf8')));
let final=adapt(fs.readFileSync(path.join(previous,'finalize.cjs'),'utf8')).replaceAll('focusedTests:32','focusedTests:11').replaceAll('regressionTests:293','regressionTests:308').replace("js.includes('名义本金必须大于 0。')","js.includes('已触发强平线')").replace("js.includes('合约已到期，请选择晚于当前时间的到期日期。')","js.includes('剩余补款时间（原追保期限）')");
const from=final.indexOf("  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"),to=final.indexOf("\n  console.log(",from);assert.ok(from>0&&to>from);
const text='# 保证金总览风险提示\n\n总览及保证金详情标题旁突出卖方已触发强平线；风险框、角标和倒计时改为红色。警示区在保证金列之前，买卖双方均显示准确的风险方。\n\n有链上截止时间时按原时间实时倒数，12小时窗口显示实际剩余时间。已超时显示00:00:00及超时说明；无截止时间时不创建12小时宽限期。期权买方不显示保证金倒计时。\n\n11项专项及308项前端/订单回归通过。基线与线上构建匹配；修改构建、线上文件校验、补丁重放、隔离回滚及远程回滚预检通过。\n\n本次仅前端；合约、风险阈值、追加入口规则、资金、提醒后台和强制绑定开关不变。真实钱包订单视觉体验待人工复测。\n\n交付：frontend-margin-overview.tgz、change.patch、verification.json、rollback.bat。回滚默认只预检，--apply回滚前端，保留后台和数据库。\n';
final=final.slice(0,from)+"  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"+JSON.stringify(text)+");"+final.slice(to);
fs.writeFileSync(path.join(__dirname,'finalize.cjs'),final);
console.log('MARGIN_OVERVIEW_OPS_READY');
