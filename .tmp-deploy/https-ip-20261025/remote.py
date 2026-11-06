"""Scoped NST HTTPS operations; reuse the existing server credential document."""
import argparse, base64, hashlib, json, pathlib, shlex, sys, time
import paramiko

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
HOST = '165.154.40.91'

def connect():
    lines = [line.strip() for line in (ROOT / 'contracts' / '临时服务器.md').read_text(encoding='utf-8-sig').splitlines()]
    password = lines[lines.index('密码') + 1]
    client = paramiko.SSHClient()
    client.load_system_host_keys()
    known = HERE / 'known_hosts'
    if known.exists(): client.load_host_keys(str(known))
    class PinFirstUse(paramiko.MissingHostKeyPolicy):
        def missing_host_key(self, c, hostname, key):
            c.get_host_keys().add(hostname, key.get_name(), key)
            c.save_host_keys(str(known))
    client.set_missing_host_key_policy(PinFirstUse())
    started = time.monotonic()
    client.connect(HOST, username='ubuntu', password=password, timeout=20, auth_timeout=20, banner_timeout=20, look_for_keys=False, allow_agent=False)
    fingerprint = base64.b64encode(hashlib.sha256(client.get_transport().get_remote_server_key().asbytes()).digest()).decode().rstrip('=')
    return client, password, round(time.monotonic()-started, 3), fingerprint

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('script', help='Local reviewed shell script, uploaded and run with sudo')
    parser.add_argument('--record', required=True)
    parser.add_argument('--asset', action='append', default=[])
    parser.add_argument('--arg', action='append', default=[])
    parser.add_argument('--download', action='append', default=[])
    args = parser.parse_args()
    script = pathlib.Path(args.script).resolve()
    if script.parent != HERE or script.suffix != '.sh': raise ValueError('Script must be scoped to this operation directory')
    script_bytes=script.read_bytes()
    client, password, seconds, fingerprint = connect()
    try:
        remote = '/tmp/nst-https-ip-20261025-' + script.name
        sftp = client.open_sftp()
        for asset in args.asset:
            source=(HERE/asset).resolve()
            if source.parent!=HERE: raise ValueError('Asset exceeds operation scope')
            destination='/tmp/nst-https-ip-20261025-'+source.name
            with sftp.file(destination,'wb') as f: f.write(source.read_bytes())
            sftp.chmod(destination,0o600)
        with sftp.file(remote, 'wb') as f: f.write(script_bytes)
        sftp.chmod(remote, 0o700)
        sftp.close()
        command = 'sudo -k -S -p "" bash ' + shlex.quote(remote) + ''.join(' '+shlex.quote(arg) for arg in args.arg)
        stdin, stdout, stderr = client.exec_command(command, timeout=240)
        stdin.write(password+'\n'); stdin.flush(); stdin.channel.shutdown_write()
        out = stdout.read().decode('utf-8', 'replace')
        err = stderr.read().decode('utf-8', 'replace')
        code = stdout.channel.recv_exit_status()
        # Never emit server credentials, even if an underlying command accidentally echoes input.
        out, err = out.replace(password, '[REDACTED]'), err.replace(password, '[REDACTED]')
        downloads=[]
        if code==0 and args.download:
            sftp=client.open_sftp()
            for name in args.download:
                if pathlib.Path(name).name!=name or 'privkey' in name or name.endswith('.env'): raise ValueError('Only named public configuration exports allowed')
                destination=HERE/name
                sftp.get('/tmp/nst-https-ip-20261025-export-'+name,str(destination))
                downloads.append(dict(file=name,sha256=hashlib.sha256(destination.read_bytes()).hexdigest()))
            sftp.close()
        record = dict(host=HOST, sshFingerprint='SHA256:'+fingerprint, sshConnectSeconds=seconds, script=script.name, scriptSha256=hashlib.sha256(script_bytes).hexdigest(), command='sudo bash '+remote+''.join(' '+shlex.quote(arg) for arg in args.arg), assets=args.asset, downloads=downloads, exitStatus=code, stdout=out, stderr=err)
        target=HERE/args.record
        target.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps({**record,'stdout':out[-9000:],'stderr':err[-4000:]}, ensure_ascii=False, indent=2))
        sys.exit(code)
    finally:
        client.close()

if __name__ == '__main__': main()
