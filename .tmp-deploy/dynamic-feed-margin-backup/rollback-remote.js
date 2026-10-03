const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
const verifyOnly = process.argv.includes('--verify-only');
const doc = fs.readFileSync(path.resolve(__dirname, '../../contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map((line) => line.trim());
const password = doc[doc.indexOf('密码') + 1];
if (!password) throw new Error('Missing server password');
const backup = '/opt/nst/app/frontend.backup-20260925-134835';
const current = '/opt/nst/app/frontend';
const checks = `test -d ${backup} && test -f ${current}/assets/index-C1JADdcO.js && pm2 describe nst-margin-keeper >/dev/null`;
const escape = (value) => value.replace(/'/g, "'\"'\"'");
const restore = `set -e; test -d ${backup}; test -f ${current}/assets/index-C1JADdcO.js; mv ${current} ${current}.disabled-dynamic-feed-20260925; mv ${backup} ${current}; nginx -t; systemctl reload nginx`;
const command = verifyOnly
  ? checks
  : `${checks} && pm2 stop nst-margin-keeper && pm2 save && printf '%s\\n' '${escape(password)}' | sudo -S bash -lc '${escape(restore)}'`;
const conn = new Client();
conn.on('ready', () => conn.exec(command, (error, stream) => {
  if (error) throw error;
  let output = '';
  stream.on('data', (chunk) => { output += chunk.toString(); });
  stream.stderr.on('data', (chunk) => { output += chunk.toString(); });
  stream.on('close', (code) => {
    if (code !== 0) { console.error('Remote rollback failed', output.replaceAll(password, '***')); process.exitCode = 1; }
    else console.log(verifyOnly ? 'REMOTE_ROLLBACK_READY' : 'REMOTE_FRONTEND_AND_KEEPER_RESTORED');
    conn.end();
  });
})).on('error', (error) => { console.error(error.message); process.exitCode = 1; }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
