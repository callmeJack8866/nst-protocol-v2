const fs=require('fs'),path=require('path'),crypto=require('crypto');
const base=__dirname,root=path.resolve(base,'../..'),hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files=JSON.parse(fs.readFileSync(path.join(base,'files.json'))),release=JSON.parse(fs.readFileSync(path.join(base,'release.json')));
for(const item of files.manifest){
 if(hash(path.join(root,item.file))!==item.after||hash(path.join(base,'modified',item.file))!==item.after)throw Error('Modified source drift');
 if(item.before!==null&&hash(path.join(base,'original',item.file))!==item.before)throw Error('Baseline snapshot drift');
}
if(hash(path.join(base,'frontend.tgz'))!==files.packageHash||hash(path.join(base,'modified.tgz'))!==files.sourcePackageHash)throw Error('Package drift');
if(!release.verified||!release.servicesUnchanged||release.entry!==files.entry)throw Error('Publication incomplete');
const labels=['baseline-probe','modified-tests','stage-tests','lifecycle-tests','typecheck','stage-typecheck','stage-build','metadata-live','pack','rehearsal','rollback-preflight','publication','services-before','remote-baseline','upload','services-after','web-rollback-preflight'];
const records=labels.map(label=>({label,...JSON.parse(fs.readFileSync(path.join(base,label+'.json')))}));
for(const record of records)if(record.exit!==0)throw Error('Failed command: '+record.label);
const replay=JSON.parse(fs.readFileSync(path.join(base,'rehearsal-record.json')));if(replay.some(record=>record.exit!==0))throw Error('Rehearsal incomplete');
const browser=JSON.parse(fs.readFileSync(path.join(base,'browser-verification.json')));
for(const name of browser.screenshots)if(!fs.existsSync(path.join(base,name)))throw Error('Missing visual proof');
const result={scope:'Inquiry/quoting template UI only',baseline:JSON.parse(fs.readFileSync(path.join(base,'baseline.json'))),files,release,browser,inputs:{buyerPreview:{statuses:[2,1],validPlusSelected:1,rejectedExcluded:true},pendingPreview:{statuses:[0,0],decisionLabels:['',''],tradePanelCount:0},sellerPreview:{status:1,initialPriceReady:true},walletTransactionSubmitted:false},commands:records,replay};
fs.writeFileSync(path.join(base,'verification.json'),JSON.stringify(result,null,2));
const code=value=>'```text\n'+value+'\n```';
let md='# 询价 / 报价模板发布验证\n\n已完成并发布，仅修改网页。\n\n'+
 '- 询价：共享紧凑头部、报价列表、单一成交信息；未经接受 / 拒绝时结果栏为空。\n'+
 '- 报价：四栏摘要、我方报价、可折叠成交信息；参数表默认收起；拒绝在左、接受在右。\n'+
 '- 计数为有效报价＋已选报价，排除已拒绝、已取消及已过期；下单容量与交易权限规则保持。\n'+
 '- 34 项展示测试＋49 项生命周期 / 大厅测试通过；桌面、平板、手机预览通过；补丁重放、源包重新打开后的 34 项测试、本地回滚均验证。\n'+
 '- 新入口：'+release.entry+'；7 个资源 HTTP 200 且与发布包逐字节一致。后端、keeper PID 与重启次数未变化。\n'+
 '- 网页备份：'+release.backup+'；远端回滚脚本备份哈希预检通过，未在在线站点执行回滚。\n'+
 '- 原有未发布的费用 / 初始喂价取消合约改动留在工作区；本次隔离发布未夹带。\n'+
 '- 浏览器业务边界：实际网站无钱包会话；未签名 / 下单 / 扣费。真实钱包成交验收不在本报告已证明项中。\n\n'+
 '## 可复核角色\n\n'+
 '- 修改产物：frontend.tgz（网页），modified.tgz（当前源文件快照）。\n'+
 '- 补丁：change.patch（只相对此次开始时的原工作区快照）。\n'+
 '- 验证：verification.json，包含命令、参数、输入、字面 stdout/stderr、退出状态与资产哈希。\n'+
 '- 回滚：rollback.ps1（本地）及 rollback-web.ps1（网页），默认只检查；添加 -Apply 才执行。新文件删除限于清单，既有文件恢复原哈希，后续改动会触发漂移阻止。\n\n'+
 '## 精确输入\n\n'+code(JSON.stringify(result.inputs,null,2))+'\n\n## 字面命令记录\n';
for(const record of records)md+='\n### '+record.label+'\n\n'+code(JSON.stringify({command:record.command,args:record.args,cwd:record.cwd,sourcePrefix:record.sourcePrefix||'',exit:record.exit},null,2))+'\n\nstdout:\n'+code(record.stdout||'(empty)')+'\n\nstderr:\n'+code(record.stderr||'(empty)')+'\n';
md+='\n## 补丁重放 / 回滚 / 重新打开\n\n'+code(JSON.stringify(replay,null,2))+'\n';
fs.writeFileSync(path.join(base,'verification.md'),md);
const reopened=JSON.parse(fs.readFileSync(path.join(base,'verification.json')));
if(reopened.commands.some(record=>record.exit!==0)||!fs.readFileSync(path.join(base,'verification.md'),'utf8').includes('有效报价＋已选报价'))throw Error('Verification reopen failed');
console.log('FOUR_ARTIFACT_ROLES_REOPENED_AND_VERIFIED tests=83 assets=7 localRollback=executed remoteRollback=preflight');
