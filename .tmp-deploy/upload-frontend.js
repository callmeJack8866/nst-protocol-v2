const path = require('path');
const { Client } = require('ssh2');

const conn = new Client();
const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.NST_FRONTEND_PACKAGE;
const remotePackage = `/tmp/${path.basename(localPackage || 'nst-frontend.tgz')}`;

if (!password || !localPackage) {
  console.error('Missing NST_SERVER_PASSWORD or NST_FRONTEND_PACKAGE');
  process.exit(1);
}

function sudo(command) {
  const escapedCommand = command.replace(/'/g, "'\"'\"'");
  const escapedPassword = password.replace(/'/g, "'\"'\"'");
  return `printf '%s\\n' '${escapedPassword}' | sudo -S bash -lc '${escapedCommand}'`;
}

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';
      stream.on('close', (code) => resolve({ code, stdout, stderr }));
      stream.on('data', (data) => { stdout += data.toString(); });
      stream.stderr.on('data', (data) => { stderr += data.toString(); });
    });
  });
}

function upload() {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut(localPackage, remotePackage, (putErr) => {
        if (putErr) return reject(putErr);
        resolve();
      });
    });
  });
}

conn
  .on('ready', async () => {
    console.log(`Uploading ${localPackage} -> ${remotePackage}`);
    await upload();

    const deployCommand = [
      'set -e',
      'target=/opt/nst/app/frontend',
      'backup=/opt/nst/app/frontend.backup-$(date +%Y%m%d-%H%M%S)',
      'if [ -d "$target" ]; then mv "$target" "$backup"; echo "BACKUP=$backup"; fi',
      'mkdir -p "$target"',
      `tar -xzf '${remotePackage.replace(/'/g, "'\"'\"'")}' -C "$target"`,
      'chown -R www-data:www-data "$target"',
      'nginx -t',
      'systemctl reload nginx',
      'find "$target" -maxdepth 2 -type f | sort | head -30',
    ].join('; ');

    const result = await exec(sudo(deployCommand));
    console.log(result.stdout.trim());
    if (result.stderr.trim()) console.error(result.stderr.trim().replace(password, '***'));
    if (result.code !== 0) process.exit(result.code);
    conn.end();
  })
  .on('error', (err) => {
    console.error(err.message);
    process.exit(1);
  })
  .connect({
    host: '165.154.40.91',
    port: 22,
    username: 'ubuntu',
    password,
    readyTimeout: 20000,
  });
