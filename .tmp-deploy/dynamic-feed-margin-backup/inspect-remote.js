const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
const doc = fs.readFileSync(path.resolve(__dirname, '../../contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map((line) => line.trim());
const password = doc[doc.indexOf('密码') + 1];
if (!password) throw new Error('Missing server password');
const conn = new Client();
conn.on('ready', () => {
  conn.exec('pm2 list | grep nst-margin-keeper; sha256sum /home/ubuntu/nst-margin-keeper/margin-service.cjs; tail -n 6 /home/ubuntu/.pm2/logs/nst-margin-keeper-out.log | cut -c1-180; tail -n 3 /home/ubuntu/.pm2/logs/nst-margin-keeper-error.log | cut -c1-180', (error, stream) => {
    if (error) throw error;
    stream.on('data', (chunk) => process.stdout.write(chunk.toString()));
    stream.stderr.on('data', (chunk) => process.stderr.write(chunk.toString()));
    stream.on('close', () => conn.end());
  });
}).on('error', (error) => { console.error(error.message); process.exitCode = 1; }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
