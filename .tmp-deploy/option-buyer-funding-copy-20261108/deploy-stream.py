import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tarfile


HERE = Path(__file__).resolve().parent
OPS = HERE.parent / "https-ip-20261025"
TAG = "option-buyer-funding-copy-20261108"
NAMES = (
    f"frontend-{TAG}.tgz",
    f"{TAG}.sha256",
    f"{TAG}-before.sha256",
    f"deploy-{TAG}.sh",
    f"rollback-{TAG}.sh",
)
spec = importlib.util.spec_from_file_location("nst_remote", OPS / "remote.py")
remote = importlib.util.module_from_spec(spec)
spec.loader.exec_module(remote)

buffer = io.BytesIO()
with tarfile.open(fileobj=buffer, mode="w") as archive:
    for name in NAMES:
        archive.add(OPS / name, arcname="nst-https-ip-20261025-" + name, recursive=False)

client, password, seconds, fingerprint = remote.connect()
if "SHA256:" + fingerprint != "SHA256:JQKKekTQlBT95sJ794lD/k7CJJv3PEURAE4dAVDLIzE":
    client.close()
    raise ValueError("Server fingerprint mismatch")
stage = f"/tmp/nst-stream-{TAG}"
record = {"host": remote.HOST, "sshFingerprint": "SHA256:" + fingerprint, "sshConnectSeconds": seconds, "assets": NAMES, "steps": []}
record_path = OPS / f"deploy-{TAG}.json"


def run(command, data):
    stdin, stdout, stderr = client.exec_command(command, timeout=90)
    stdin.write(data)
    stdin.flush()
    stdin.channel.shutdown_write()
    out = stdout.read().decode("utf-8", "replace").replace(password, "[REDACTED]")
    err = stderr.read().decode("utf-8", "replace").replace(password, "[REDACTED]")
    status = stdout.channel.recv_exit_status()
    record["steps"].append(dict(command=command, stdout=out, stderr=err, exitStatus=status))
    return status, out, err


try:
    checks = "".join(
        " && test \"$(sha256sum " + stage + "/nst-https-ip-20261025-" + name + " | cut -d ' ' -f1)\" = "
        + hashlib.sha256((OPS / name).read_bytes()).hexdigest()
        for name in NAMES
    )
    moves = "".join(
        " && mv -f " + stage + "/nst-https-ip-20261025-" + name + " /tmp/nst-https-ip-20261025-" + name
        for name in NAMES
    )
    upload = f"umask 077 && mkdir {stage} && tar -xf - -C {stage}" + checks + moves + f" && rmdir {stage}"
    status, out, err = run(upload, buffer.getvalue())
    if status == 0:
        status, out, err = run(f"sudo -k -S -p '' bash /tmp/nst-https-ip-20261025-deploy-{TAG}.sh", (password + "\n").encode())
    record.update(exitStatus=status, stdout=out, stderr=err)
    if status == 0:
        command = f"sudo -k -S -p '' bash /tmp/nst-https-ip-20261025-rollback-{TAG}.sh --check"
        check_status, check_out, check_err = run(command, (password + "\n").encode())
        (OPS / f"rollback-{TAG}.json").write_text(json.dumps({
            "command": command, "exitStatus": check_status, "stdout": check_out, "stderr": check_err,
        }, ensure_ascii=True, indent=2), encoding="utf-8")
        record["rollbackPreflightExitStatus"] = check_status
    print(json.dumps(record, ensure_ascii=True, indent=2))
    raise SystemExit(status)
finally:
    record_path.write_text(json.dumps(record, ensure_ascii=True, indent=2), encoding="utf-8")
    client.close()
