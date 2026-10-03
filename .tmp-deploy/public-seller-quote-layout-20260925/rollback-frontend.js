const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');

const root = path.resolve(__dirname, '../..');
const lines = fs.readFileSync(path.join(root, 'contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map((line) => line.trim());
const password = lines[lines.indexOf('密码') + 1];
if (!password) throw new Error('Server password is not configured');

const apply = process.argv.includes('--apply');
const conn = new Client();
const target = '/opt/nst/app/frontend';
const backup = '/opt/nst/app/frontend.backup-20260925-154306';
const replaced = '/opt/nst/app/frontend.replaced-public-seller-quote-layout-20260925';
const command = apply
  ? `set -e; test -f '${target}/assets/index-DsfirtjO.js'; test -f '${backup}/assets/index-CnklcNfE.js'; test ! -e '${replaced}'; mv '${target}' '${replaced}'; mv '${backup}' '${target}'; chown -R www-data:www-data '${target}'; nginx -t; systemctl reload nginx; echo FRONTEND_ROLLBACK_OK`
  : `set -e; test -f '${target}/assets/index-DsfirtjO.js'; test -f '${backup}/assets/index-CnklcNfE.js'; echo FRONTEND_ROLLBACK_DRY_RUN_OK`;
const escaped = command.replace(/'/g, `'"'"'`);
const escapedPassword = password.replace(/'/g, `'"'"'`);

conn.on('ready', () => {
  conn.exec(`printf '%s\n' '${escapedPassword}' | sudo -S bash -lc '${escaped}'`, (error, stream) => {
    if (error) throw error;
    stream.on('data', (data) => process.stdout.write(data));
    stream.stderr.on('data', (data) => process.stderr.write(data.toString().replaceAll(password, '***')));
    stream.on('close', (code) => {
      conn.end();
      if (code !== 0) process.exitCode = code;
    });
  });
}).on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
}).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
