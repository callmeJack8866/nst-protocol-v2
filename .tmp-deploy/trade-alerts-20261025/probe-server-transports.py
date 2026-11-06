"""Real provider preflight from the existing server; secrets travel on SSH stdin only."""
import importlib.util, json, pathlib, shlex, subprocess, time, datetime
HERE=pathlib.Path(__file__).resolve().parent
ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location('nst_https_remote',ROOT/'.tmp-deploy/https-ip-20261025/remote.py')
helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
config=json.loads(subprocess.check_output(['node','-e',"const c=require('./services/trade-alerts/dist/config').loadConfig();process.stdout.write(JSON.stringify({smtp:c.smtp,tg:c.tg,required:c.required}));"],cwd=ROOT,text=True))
assert config['required'] is False
identifier='TG-SERVER-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d%H%M%S')
PROGRAM=r'''
import json,sys,ssl,smtplib,urllib.request,urllib.error,datetime
c=json.load(sys.stdin); result={'id':c['id'],'required':False,'smtp':'not_attempted','telegram':{'delivery':'not_attempted','recipientConfirmed':False}}
try:
 s=c['smtp']; smtp=smtplib.SMTP_SSL(s['host'],s['port'],timeout=15,context=ssl.create_default_context()) if s['secure'] else smtplib.SMTP(s['host'],s['port'],timeout=15)
 if not s['secure']: smtp.starttls(context=ssl.create_default_context())
 smtp.login(s['user'],s['password']); smtp.quit(); result['smtp']='authenticated_from_server'
except Exception as e:
 result['smtp']='failed';result['smtpErrorType']=type(e).__name__;result['smtpCode']=getattr(e,'smtp_code',None)
stage='getMe'
def api(method,body):
 request=urllib.request.Request('https://api.telegram.org/bot'+c['tg']['token']+'/'+method,data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(request,timeout=20,context=ssl.create_default_context()) as response: return json.load(response)
try:
 me=api('getMe',{});assert me.get('ok') and me['result'].get('username','').lower()==c['tg']['username'].lower()
 result['telegram']['identityVerified']=True;result['telegram']['username']=me['result']['username']
 stage='getWebhookInfo';hook=api(stage,{});assert hook.get('ok');result['telegram']['webhookAbsent']=not bool(hook['result'].get('url'))
 if not result['telegram']['webhookAbsent']: raise ValueError('EXISTING_WEBHOOK')
 stage='getUpdates';updates=api(stage,{'timeout':0,'limit':100,'allowed_updates':['message']});assert updates.get('ok')
 chats={}
 for update in updates['result']:
  m=update.get('message',{}); sender=m.get('from',{});chat=m.get('chat',{})
  if chat.get('type')=='private' and chat.get('id')==sender.get('id') and not sender.get('is_bot') and m.get('text','').split(' ')[0]=='/start':chats[chat['id']]=sender.get('username','')
 result['telegram']['availablePrivateStarts']=len(chats)
 if len(chats)!=1:raise ValueError('START_OR_CHAT_CONFIRMATION_REQUIRED')
 destination,username=next(iter(chats.items()));result['telegram']['recipientMask']='@'+username[:2]+'***' if username else 'TG ***'+str(destination)[-4:]
 stage='sendMessage';result['telegram']['delivery']='unknown'
 sent=api(stage,{'chat_id':destination,'text':'NST 交易提醒渠道测试\n测试编号：'+c['id']+'\n这是从 NST 服务器发送的真实渠道测试，不代表订单或资金操作成功。无需签名或转账。请核对编号确认收到。','reply_markup':{'inline_keyboard':[[{'text':'打开 NST','url':'https://165.154.40.91/nst/orders'}]]}})
 result['telegram']['delivery']='sent' if sent.get('ok') and isinstance(sent.get('result',{}).get('message_id'),int) else 'failed'
 if sent.get('ok'):result['telegram']['providerId']=str(sent['result']['message_id'])
 else:result['telegram']['providerErrorCode']=sent.get('error_code')
except Exception as e:
 result['telegram']['stage']=stage;result['telegram']['errorType']=type(e).__name__
 if isinstance(e,urllib.error.HTTPError):result['telegram']['httpStatus']=e.code
 if isinstance(e,ValueError):result['telegram']['errorCode']=str(e) if str(e) in ['EXISTING_WEBHOOK','START_OR_CHAT_CONFIRMATION_REQUIRED'] else 'INVALID_PROVIDER_RESPONSE'
result['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();print(json.dumps(result))
'''
client,password,seconds,fingerprint=helper.connect()
try:
 stdin,stdout,stderr=client.exec_command('python3 -c '+shlex.quote(PROGRAM),timeout=90)
 stdin.write(json.dumps({**config,'id':identifier}));stdin.flush();stdin.channel.shutdown_write()
 output=stdout.read().decode();error=stderr.read().decode();code=stdout.channel.recv_exit_status()
 if code or not output.strip():
  result={'id':identifier,'exitStatus':code,'error':'REMOTE_PREFLIGHT_PROCESS_FAILED'}
 else:
  result=json.loads(output);result['exitStatus']=0 if result['smtp']=='authenticated_from_server' and result['telegram']['delivery']=='sent' else 1
 result['sshConnectSeconds']=seconds;result['secretsPersistedOnServer']=False
 target=HERE/('server-transports-'+identifier+'.json');target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({**result,'recordPath':str(target)},ensure_ascii=False))
finally:client.close()
