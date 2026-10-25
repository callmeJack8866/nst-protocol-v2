const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
const lines = fs.readFileSync(path.resolve(__dirname, '../../contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map(s => s.trim());
const password = lines[lines.indexOf('密码') + 1];
if (!password) throw Error('Server credential missing');
const command = process.argv[2];
if (!command) throw Error('Command missing');
const conn = new Client();
conn.on('ready', () => {
  if (command === '--upload') {
    conn.sftp((error, sftp) => { if (error) throw error; sftp.fastPut(path.resolve(process.argv[3]), process.argv[4], error => { if (error) { console.error(error.message); process.exitCode = 1; } else console.log('UPLOAD_OK'); conn.end(); }); });
    return;
  }
  if (command === '--download') {
    fs.mkdirSync(path.dirname(path.resolve(process.argv[4])), { recursive: true });
    conn.sftp((error, sftp) => { if (error) throw error; sftp.fastGet(process.argv[3], path.resolve(process.argv[4]), error => { if (error) { console.error(error.message); process.exitCode = 1; } else console.log('DOWNLOAD_OK'); conn.end(); }); });
    return;
  }
  conn.exec(command === '--sudo' ? 'sudo -S '+process.argv[3] : command, (error, stream) => {
  if (error) { console.error(error.message); conn.end(); process.exitCode = 1; return; }
  let out = '', err = '';
  stream.on('data', c => out += c.toString()); stream.stderr.on('data', c => err += c.toString());
  if (command === '--sudo') stream.end(password+'\n');
  stream.on('close', code => { process.stdout.write(out.replaceAll(password, '[REDACTED]')); process.stderr.write(err.replaceAll(password, '[REDACTED]')); conn.end(); process.exitCode = code || 0; });
}); }).on('error', error => { console.error(error.message); process.exitCode = 1; }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
