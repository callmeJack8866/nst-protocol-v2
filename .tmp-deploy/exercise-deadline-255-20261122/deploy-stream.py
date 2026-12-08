import hashlib,importlib.util,io,json,tarfile,time
from pathlib import Path
HERE=Path(__file__).resolve().parent
OPS=HERE.parent/'https-ip-20261025'
TAG='exercise-deadline-255-20261122'
NAMES=[TAG+'.tgz',TAG+'-release.json','deploy-'+TAG+'.sh','rollback-'+TAG+'.sh','verify-'+TAG+'.sh']
spec=importlib.util.spec_from_file_location('nst_remote',OPS/'remote.py')
remote=importlib.util.module_from_spec(spec);spec.loader.exec_module(remote)
buffer=io.BytesIO()
with tarfile.open(fileobj=buffer,mode='w') as archive:
 for name in NAMES:archive.add(OPS/name,arcname='nst-https-ip-20261025-'+name,recursive=False)
client,password,seconds,fingerprint=remote.connect()
assert 'SHA256:'+fingerprint=='SHA256:JQKKekTQlBT95sJ794lD/k7CJJv3PEURAE4dAVDLIzE'
record={'host':remote.HOST,'sshFingerprint':'SHA256:'+fingerprint,'sshConnectSeconds':seconds,'steps':[]}
def run(command,data):
 started=time.monotonic();stdin,stdout,stderr=client.exec_command(command,timeout=180);stdin.write(data);stdin.flush();stdin.channel.shutdown_write()
 out=stdout.read().decode('utf8','replace').replace(password,'[REDACTED]');err=stderr.read().decode('utf8','replace').replace(password,'[REDACTED]');status=stdout.channel.recv_exit_status()
 r={'command':command,'stdout':out,'stderr':err,'exitStatus':status,'elapsedSeconds':round(time.monotonic()-started,3)};record['steps'].append(r);return r
try:
 stage='/tmp/nst-stream-'+TAG
 checks=''.join(' && test "$(sha256sum '+stage+'/nst-https-ip-20261025-'+n+' | cut -d \' \' -f1)" = '+hashlib.sha256((OPS/n).read_bytes()).hexdigest() for n in NAMES)
 moves=''.join(' && mv -f '+stage+'/nst-https-ip-20261025-'+n+' /tmp/nst-https-ip-20261025-'+n for n in NAMES)
 r=run('umask 077 && mkdir '+stage+' && tar -xf - -C '+stage+checks+moves+' && rmdir '+stage,buffer.getvalue())
 if r['exitStatus']==0:r=run("sudo -k -S -p '' bash /tmp/nst-https-ip-20261025-deploy-"+TAG+'.sh',(password+'\n').encode())
 record.update({k:r[k] for k in ['exitStatus','stdout','stderr']})
 if r['exitStatus']==0:
  check=run("sudo -k -S -p '' bash /tmp/nst-https-ip-20261025-rollback-"+TAG+'.sh --check',(password+'\n').encode());(OPS/('rollback-'+TAG+'.json')).write_text(json.dumps(check,ensure_ascii=True,indent=2),encoding='utf8');assert check['exitStatus']==0
 print(json.dumps({'exitStatus':r['exitStatus'],'lastOutput':r['stdout'][-2500:],'errors':r['stderr'][-1000:]},ensure_ascii=True))
 raise SystemExit(r['exitStatus'])
finally:
 (OPS/('deploy-'+TAG+'.json')).write_text(json.dumps(record,ensure_ascii=True,indent=2),encoding='utf8');client.close()
