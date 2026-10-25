const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
const root = path.resolve(__dirname, '../..');
const lines = fs.readFileSync(path.join(root, 'contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map(l => l.trim());
const password = lines[lines.indexOf('密码') + 1];
if (!password) throw Error('Server credentials missing');
const expected = JSON.parse(fs.readFileSync(path.join(__dirname, 'served-release.json'), 'utf8')).files['index.html'].sha256;
const target = '/opt/nst/app/frontend';
const backup = '/opt/nst/app/frontend.backup-20261003-164654';
const retired = '/opt/nst/app/frontend.replaced-proactive-margin-20261003';
const apply = process.argv.includes('--apply');
const checks = `set -e; test -f '${target}/assets/index-BCnjrEzC.js'; test -f '${backup}/index.html'; test "$(sha256sum '${target}/index.html' | cut -d ' ' -f 1)" = '${expected}'; oldhash=$(sha256sum '${backup}/index.html' | cut -d ' ' -f 1); nginx -t`;
const command = checks + (apply
  ? `; test ! -e '${retired}'; mv '${target}' '${retired}'; cp -a '${backup}' '${target}'; chown -R www-data:www-data '${target}'; nginx -t; systemctl reload nginx; test "$(sha256sum '${target}/index.html' | cut -d ' ' -f 1)" = "$oldhash"; echo FRONTEND_ROLLBACK_OK`
  : `; sha256sum '${backup}/index.html'; echo FRONTEND_ROLLBACK_DRY_RUN_OK`);
const quote = value => `'${value.replace(/'/g, `'"'"'`)}'`;
const conn = new Client();
conn.on('ready', () => {
  conn.exec(`printf '%s\\n' ${quote(password)} | sudo -S bash -lc ${quote(command)}`, (error, stream) => {
    if (error) { console.error(error.message); conn.end(); process.exitCode = 1; return; }
    stream.on('data', data => process.stdout.write(data));
    stream.stderr.on('data', data => process.stderr.write(data.toString().replaceAll(password, '***')));
    stream.on('close', code => { conn.end(); if (code) process.exitCode = code; });
  });
}).on('error', error => { console.error(error.message.replaceAll(password, '***')); process.exitCode = 1; })
  .connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
