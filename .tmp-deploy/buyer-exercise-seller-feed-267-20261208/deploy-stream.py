import hashlib
import importlib.util
import io
import json
import tarfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
OPS = HERE.parent / 'https-ip-20261025'
TAG = 'buyer-exercise-seller-feed-267-20261208'
NAMES = [f'frontend-{TAG}.tgz', f'{TAG}.sha256', f'{TAG}-before.sha256',
         f'deploy-{TAG}.sh', f'rollback-{TAG}.sh']
spec = importlib.util.spec_from_file_location('nst_remote', OPS / 'remote.py')
remote = importlib.util.module_from_spec(spec)
spec.loader.exec_module(remote)
release = json.loads((HERE / 'verification.json').read_text(encoding='utf8'))
assert release['prepared'] and release['preflightVerified'], 'Run --verify-before-deploy first'
assert hashlib.sha256((OPS / NAMES[0]).read_bytes()).hexdigest() == release['archiveSha256']

buffer = io.BytesIO()
with tarfile.open(fileobj=buffer, mode='w') as stream:
    for name in NAMES:
        stream.add(OPS / name, arcname='nst-https-ip-20261025-' + name, recursive=False)

client, password, seconds, fingerprint = remote.connect()
assert 'SHA256:' + fingerprint == 'SHA256:JQKKekTQlBT95sJ794lD/k7CJJv3PEURAE4dAVDLIzE'
record = {'host': remote.HOST, 'sshFingerprint': 'SHA256:' + fingerprint,
          'sshConnectSeconds': seconds, 'steps': []}

def run(command, data):
    start = time.monotonic()
    stdin, stdout, stderr = client.exec_command(command, timeout=90)
    stdin.write(data)
    stdin.flush()
    stdin.channel.shutdown_write()
    out = stdout.read().decode('utf8', 'replace').replace(password, '[REDACTED]')
    err = stderr.read().decode('utf8', 'replace').replace(password, '[REDACTED]')
    result = {'command': command, 'stdout': out, 'stderr': err,
              'exitStatus': stdout.channel.recv_exit_status(), 'elapsedSeconds': round(time.monotonic() - start, 3)}
    record['steps'].append(result)
    return result

try:
    stage = '/tmp/nst-stream-' + TAG
    checks = ''.join(' && test "$(sha256sum ' + stage + '/nst-https-ip-20261025-' + n
                     + ' | cut -d \' \' -f1)" = ' + hashlib.sha256((OPS / n).read_bytes()).hexdigest() for n in NAMES)
    moves = ''.join(' && mv -f ' + stage + '/nst-https-ip-20261025-' + n
                    + ' /tmp/nst-https-ip-20261025-' + n for n in NAMES)
    result = run('umask 077 && mkdir ' + stage + ' && tar -xf - -C ' + stage + checks + moves + ' && rmdir ' + stage, buffer.getvalue())
    if result['exitStatus'] == 0:
        result = run("sudo -k -S -p '' bash /tmp/nst-https-ip-20261025-deploy-" + TAG + '.sh', (password + '\n').encode())
    record.update({k: result[k] for k in ['exitStatus', 'stdout', 'stderr']})
    print(json.dumps({'exitStatus': result['exitStatus'], 'stdout': result['stdout'][-2500:],
                      'stderr': result['stderr'][-1000:]}, ensure_ascii=True))
    raise SystemExit(result['exitStatus'])
finally:
    (OPS / ('deploy-' + TAG + '.json')).write_text(json.dumps(record, ensure_ascii=True, indent=2), encoding='utf8')
    client.close()
