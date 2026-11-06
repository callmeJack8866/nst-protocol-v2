import importlib.util,pathlib,subprocess,json,shlex,hashlib,time,sys
sys.stdout.reconfigure(encoding='utf-8')
HERE=pathlib.Path(__file__).resolve().parent;ROOT=HERE.parent.parent
spec=importlib.util.spec_from_file_location('https_remote',ROOT/'.tmp-deploy/https-ip-20261025/remote.py');helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
private=json.loads(subprocess.check_output(['node',str(HERE/'export-config.cjs')],cwd=ROOT,text=True))
state=HERE/'private-config-state.enc'
# Do not print or persist plaintext runtime credentials in the release artifacts.
payload='\n'.join(k+'='+json.dumps(str(v),ensure_ascii=False) for k,v in private['env'].items())+'\n'
client,password,seconds,fingerprint=helper.connect();start=time.monotonic()
try:
 sftp=client.open_sftp()
 for name in ['service.tgz','nst-alerts-api.service','nst-alerts-worker.service','nginx-alerts.conf','install.sh']:
  target='/tmp/nst-alerts-e2e-'+name
  with sftp.file(target,'wb') as f:f.write((HERE/name).read_bytes())
  sftp.chmod(target,0o600 if name!='install.sh' else 0o700)
 with sftp.file('/tmp/nst-alerts-e2e.env','wb') as f:
  sftp.chmod('/tmp/nst-alerts-e2e.env',0o600);f.write(payload.encode())
 sftp.close();stdin,stdout,stderr=client.exec_command('sudo -k -S -p "" bash /tmp/nst-alerts-e2e-install.sh',timeout=300);stdin.write(password+'\n');stdin.flush();stdin.channel.shutdown_write();out=stdout.read().decode('utf-8','replace');err=stderr.read().decode('utf-8','replace');code=stdout.channel.recv_exit_status()
 for value in [password,*[str(v) for k,v in private['env'].items() if any(s in k for s in ['PASSWORD','TOKEN','PRIVATE_KEY','ENCRYPTION_KEY','RPC_URL'])]]:
  if value:out=out.replace(value,'[REDACTED]');err=err.replace(value,'[REDACTED]')
 record={'command':'sudo bash /tmp/nst-alerts-e2e-install.sh','exitStatus':code,'stdout':out,'stderr':err,'sshSeconds':seconds,'releaseSeconds':round(time.monotonic()-start,3),'testWallet':private['testWallet'],'mandatoryBinding':False,'packageSha256':hashlib.sha256((HERE/'service.tgz').read_bytes()).hexdigest()};(HERE/'deployment.json').write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({**record,'stdout':out[-6000:],'stderr':err[-2500:]},ensure_ascii=False));raise SystemExit(code)
finally:client.close()
