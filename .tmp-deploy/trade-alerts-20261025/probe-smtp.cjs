const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),service=path.join(root,'services/trade-alerts'),{loadConfig}=require(path.join(service,'dist/config')),{createTransports}=require(path.join(service,'dist/transports')),nodemailer=require(path.join(service,'node_modules/nodemailer')),{maskEmail}=require(path.join(service,'dist/crypto'));
(async()=>{const config=loadConfig(),id='SMTP-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)+'-'+crypto.randomBytes(3).toString('hex'),record={id,kind:'real_smtp_self_test',startedAt:new Date().toISOString(),enabled:config.enabled,required:config.required,verification:'not_started',delivery:'not_attempted',recipientConfirmed:false};
try{
  assert.equal(config.required,false);assert.ok(config.emailReady,'SMTP_CONFIG_MISSING');assert.equal(config.smtp.host,'smtp.gmail.com','EXPECTED_GMAIL_SMTP');assert.ok(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.smtp.user),'INVALID_SMTP_ACCOUNT');assert.ok(!/[\u3400-\u9fff]/.test(config.smtp.user),'PLACEHOLDER_SMTP_ACCOUNT');
  record.destination=maskEmail(config.smtp.user);record.host=config.smtp.host;record.port=config.smtp.port;record.secure=config.smtp.secure;
  const transport=nodemailer.createTransport({host:config.smtp.host,port:config.smtp.port,secure:config.smtp.secure,requireTLS:!config.smtp.secure,auth:{user:config.smtp.user,pass:config.smtp.password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false});
  try{await transport.verify();record.verification='authenticated';}finally{transport.close();}
  // Exactly one attempt. Unknown delivery is retained; this script does not retry sends.
  const delivery=await createTransports(config).send('email',config.smtp.user,`NST 交易提醒渠道测试\n测试编号：${id}\n这是一封发信与收信验收邮件，不代表任何订单、喂价、追保或资金操作成功。\n无需签名或转账。请将测试编号告知操作人员以确认实际收到。`,'https://165.154.40.91/nst/profile#trade-alerts');
  record.delivery=delivery.state;record.code=delivery.code||null;record.providerId=delivery.providerId||null;if(delivery.state!=='sent')process.exitCode=1;
}catch(error){record.verification=record.verification==='not_started'?'failed':record.verification;record.errorCode=String(error.code||'SMTP_PREFLIGHT_FAILED');record.smtpResponseCode=Number(error.responseCode||0)||null;process.exitCode=1;}
finally{record.finishedAt=new Date().toISOString();const target=path.join(__dirname,'smtp-'+id+'.json');fs.writeFileSync(target,JSON.stringify(record,null,2));console.log(JSON.stringify({...record,recordPath:target}));}})();
