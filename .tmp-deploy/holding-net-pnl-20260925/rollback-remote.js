const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');

const verifyOnly = process.argv.includes('--verify-only');
const lines = fs.readFileSync(path.resolve(__dirname, '../../contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map((line) => line.trim());
const password = lines[lines.indexOf('密码') + 1];
if (!password) throw new Error('Missing server password');

const backup = '/opt/nst/app/frontend.backup-20260925-143020';
const current = '/opt/nst/app/frontend';
const checks = `test -d ${backup} && test -f ${current}/assets/index-GFl260K1.js`;
const escape = (value) => value.replace(/'/g, "'\"'\"'");
const restore = `set -e; ${checks}; mv ${current} ${current}.disabled-holding-net-pnl-20260925; mv ${backup} ${current}; nginx -t; systemctl reload nginx`;
const command = verifyOnly ? checks : `printf '%s\\n' '${escape(password)}' | sudo -S bash -lc '${escape(restore)}'`;

const conn = new Client();
conn.on('ready', () => conn.exec(command, (error, stream) => {
  if (error) throw error;
  let output = '';
  stream.on('data', (chunk) => { output += chunk.toString(); });
  stream.stderr.on('data', (chunk) => { output += chunk.toString(); });
  stream.on('close', (code) => {
    if (code !== 0) { console.error('Remote rollback failed', output.replaceAll(password, '***')); process.exitCode = 1; }
    else console.log(verifyOnly ? 'REMOTE_ROLLBACK_READY' : 'REMOTE_FRONTEND_RESTORED');
    conn.end();
  });
})).on('error', (error) => { console.error(error.message); process.exitCode = 1; }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
