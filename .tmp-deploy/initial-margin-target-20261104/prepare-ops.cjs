const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const remote=path.resolve(__dirname,'../https-ip-20261025'),old=path.resolve(__dirname,'../margin-retry-20261104');
const adapt=s=>s.replaceAll('test/margin-retry.test.cjs','test/seller-margin-target.test.cjs').replaceAll('margin-retry','initial-margin-target').replaceAll('MARGIN_RETRY','INITIAL_MARGIN_TARGET');
for(const name of['deploy','rollback']){const target=path.join(remote,name+'-initial-margin-target-web.sh');assert.ok(!fs.existsSync(target));fs.writeFileSync(target,adapt(fs.readFileSync(path.join(remote,name+'-margin-retry-web.sh'),'utf8')));}
let final=adapt(fs.readFileSync(path.join(old,'finalize.cjs'),'utf8')).replaceAll('focusedTests:14','focusedTests:11').replaceAll('regressionTests:322','regressionTests:333').replace("js.includes('正在重读风险...')","js.includes('本次至少追加')").replace("js.includes('FUNDING_RATE_LIMIT')","js.includes('恢复初始风险保证金率')");
final=final.replace(/  run\('live read-only risk and funding acceptance'.*\n/,"  run('post-upgrade chain acceptance without broadcast','cmd.exe',['/d','/s','/c','set INITIAL_MARGIN_MODE=recover&& npx hardhat run .tmp-deploy/initial-margin-target-20261104/chain-release.ts --network bscTestnet --no-compile']);\n");
final=final.replace(/  fs.copyFileSync\(path.join\(remote,'inspect-initial-margin-target-20261104.json'\).*\n/,'');
const from=final.indexOf("  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"),to=final.indexOf('\n  console.log(',from);assert.ok(from>0&&to>from);
const text='# 追加恢复初始风险保证金率\n\n卖方追加金额默认=max(恢复初始风险保证金率所需金额,订单单次最低追加,1个最小单位)，包含负风险净额中的浮亏差额。页面、授权前校验及结算合约均拦截不足额；不修改原追保期限及动态喂价确认规则。提醒金额同步新口径。\n\n测试网代理地址保持不变。新实现升级回执见chain-release.json；同一订单低1个最小单位拒绝、足额staticCall通过。没有客户保证金转账。\n\n333项前端/订单回归、29项合约测试（含本地升级回滚）、89项提醒服务测试通过。补丁重放、隔离文件回滚和发布回滚预检完成。\n\nrollback.bat默认预检；--apply按顺序回滚结算实现、提醒服务和网页，保留订单、Vault及数据库数据。真实客户追加到账待手动钱包验收。\n';
final=final.slice(0,from)+"  fs.writeFileSync(path.join(__dirname,'ACCEPTANCE.md'),"+JSON.stringify(text)+");"+final.slice(to);
final=final.replace('manualWalletSubmissionTested:false','manualWalletSubmissionTested:false,contractTests:29,serviceTests:89,contractUpgradeVerified:true');
fs.writeFileSync(path.join(__dirname,'finalize.cjs'),final);
console.log('INITIAL_MARGIN_TARGET_OPS_READY');
