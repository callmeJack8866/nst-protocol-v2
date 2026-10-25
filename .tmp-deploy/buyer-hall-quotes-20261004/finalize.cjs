const fs=require('fs'),path=require('path'),crypto=require('crypto'),{spawnSync}=require('child_process');
const base='.tmp-deploy/buyer-hall-quotes-20261004',sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),finalRecords=[];
function run(command,args){const r=spawnSync(command,args,{encoding:'utf8',maxBuffer:10*1024*1024});finalRecords.push({command,args,stdout:r.stdout,stderr:r.stderr,exit:r.status});fs.writeFileSync(base+'/final-commands.json',JSON.stringify(finalRecords,null,2));if(r.status!==0)throw Error(r.stderr||r.stdout||'Verification failed');return r.stdout;}
const release=JSON.parse(fs.readFileSync(base+'/release.json')),manifest=JSON.parse(fs.readFileSync(base+'/files.json'));
if(!release.verified||!release.backendAndKeeperPidsUnchanged)throw Error('Release unverified');
if(sha(base+'/frontend.tgz')!==manifest.packageHash)throw Error('Package changed');
for(const item of [...manifest.changed,...manifest.additions])if(sha(item.file)!==item.modifiedHash)throw Error('Source changed '+item.file);
if(sha(base+'/original/BuyerHall.tsx')!==sha('.tmp-deploy/quote-collapse-20261004/stage/frontend/src/pages/BuyerHall.tsx'))throw Error('Root/live source baseline mismatch');
run(process.execPath,[base+'/live-quotes.cjs']);
run('powershell',['-NoProfile','-File',base+'/rollback-web.ps1']);
const sample=JSON.parse(fs.readFileSync(base+'/live-quotes.json'));
const records=[...JSON.parse(fs.readFileSync(base+'/commands.json')),...['remote-before','deploy','remote-after'].map(name=>JSON.parse(fs.readFileSync(base+'/'+name+'.json'))),...finalRecords];
const literal=records.map(r=>'### '+r.command+' '+r.args.join(' ')+'\nInputs: '+JSON.stringify(r.env||{})+'\nExit: '+r.exit+'\n\nstdout:\n```text\n'+(r.stdout||'')+'\n```\nstderr:\n```text\n'+(r.stderr||'')+'\n```').join('\n\n');
const report=[
 '# 买方大厅报价计数与详情一致性',
 '',
 '## 核实与修改',
 '- 基线：大厅独立 quoteCounts 状态和详情独立 detailQuotes 状态；详情仅向 order.buyer 展示报价。截图中的“提交卖方报价”属于非订单买方分支，原页面没有明确列出当前钱包/订单所属钱包。仅凭截图不能确定当时是哪一步未签名。',
 '- 链上只读：#219 在区块 '+sample.blockNumber+'，买方 '+sample.buyer+'；有报价 #'+sample.quotes[0].quoteId+'，该报价已上链且当前已过期。当前有效容量为 0/5。本次不发送交易，不将当前过期状态误当作历史截图状态。',
 '- submitQuote 原逻辑已经等待钱包交易及 tx.wait()，没有发现未签名 draft 乐观增加数量。保留原资金、授权、成交校验，不凭截图重写合约。',
 '- 修改 BuyerHall：hall/detail 共用 quoteSnapshots；活动计数/钱包自己的报价/买方报价列表同源，使用同一秒级到期判断。未签名、授权中、未上链不生成报价记录；已上链的有效报价在买方接受之前可见。',
 '- 买方完整列表；卖方自己的报价；其他钱包仅数量及明确身份提示和“切换至订单买方钱包”入口。保留原其他卖方报价仅订单买方可见的产品规则。',
 '- 读取失败：保留已验证记录供参考，容量显示未知/读取失败，成交入口禁用，支持重新读取。不再把读取失败当作 0/5。',
 '- 请求修订号阻止较旧大厅读取覆盖较新详情结果；wallet/chain session guard 丢弃旧会话响应，切钱包时清空旧订单及快照；追保、初始喂价及历史分类均不改。',
 '',
 '## 验证及限制',
 '- 新增 17 项测试在 root/stage 均通过：基线失败特征、未签名/授权中/拒签/未上链/回滚无链上记录、有效/终态/到期边界、身份权限、旧响应、失败与重试；包含真实 BuyerHall JSX 的 SSR 角色/计数/按钮状态测试。',
 '- SSR 使用只读 hook mock，OrderDetailModal 降为 actions slot；没有模拟真实钱包签名，没有声明已连接钱包业务验收或浏览器整页像素验证。用户仍需分别用询价买方和报价卖方钱包复核历史场景。',
 '- 原回归：报价样式/收起各 20(root/stage)、历史分类各 23(root/stage)、动态费用15、风险10、免保证金6组、资金/状态/同步58；root/stage 两次 TypeScript/Vite 构建成功，保留已有包体积与 Browserslist 提示。',
 '- 仅隔离 stage 两个源码文件变化：'+manifest.changedStageFiles.join(', ')+'。原始 BuyerHall 与上次 live stage 哈希一致；未发布 root 里的其他合约/keeper/超时改动。',
 '- 在线 '+release.entry+'；SHA256 '+release.sha256+'；所有 '+release.assets.length+' 个 JS/CSS HTTP200 且与隔离构建逐字节一致。后端/keeper PID 保持不变。',
 '- 源码补丁检查/重放通过；本地沙盒实际回滚及当前工作区回滚预检通过；远端回滚只预检，不撤销本次发布。备份 '+release.backup+'。',
 '',
 '## 四类产物与回滚',
 '- 修改网页：'+path.resolve(base,'frontend.tgz')+'；修改源码：'+path.resolve(base,'modified.tgz')+'。',
 '- 增量补丁：'+path.resolve(base,'change.patch')+'；哈希：'+path.resolve(base,'files.json')+'。',
 '- 本记录含基线/修改后的精确命令、输入、原文 stdout/stderr 与退出状态；commands.json/final-commands.json 为结构化原始记录。',
 '- 本地回滚：powershell -NoProfile -File '+path.resolve(base,'rollback.ps1')+' -Apply。',
 '- 网页回滚：powershell -NoProfile -File '+path.resolve(base,'rollback-web.ps1')+' -Apply。省略 -Apply 为预检。只恢复本任务变更，保留其他已有改动及当前网页副本。',
 '',
 '## Literal verification records',
 literal
 ].join('\n');
fs.writeFileSync(base+'/verification.md',report);
for(const file of ['frontend.tgz','modified.tgz','change.patch','verification.md','rollback.ps1','rollback-web.ps1'])if(!fs.readFileSync(base+'/'+file).length)throw Error('Empty artifact '+file);
for(const label of ['BASELINE_CONFIRMED','LOCAL_ROLLBACK_VERIFIED','REMOTE_ROLLBACK_PREFLIGHT_OK',release.sha256])if(!report.includes(label))throw Error('Missing evidence '+label);
console.log('BUYER_HALL_QUOTES_FINAL_VERIFIED '+release.entry+'; shared counts/details and role-aware quote display; artifacts reopened; rollback verified');
