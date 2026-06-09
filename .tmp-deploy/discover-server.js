const { Client } = require('ssh2');

const conn = new Client();
const password = process.env.NST_SERVER_PASSWORD;

const commands = [
  'set -e; echo "USER=$(whoami)"; echo "HOST=$(hostname)"; echo "PWD=$(pwd)"',
  'ls -la /var/www 2>/dev/null || true',
  'find /var/www /home/ubuntu -maxdepth 4 \\( -name index.html -o -name package.json -o -name dist \\) 2>/dev/null | head -120',
  'nginx -T 2>/dev/null | grep -E "server_name|root |alias " | head -80 || true',
  'ps -ef | grep -E "nginx|pm2|node|vite" | grep -v grep || true',
  'pm2 list 2>/dev/null || true',
];

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';
      stream.on('close', (code) => resolve({ command, code, stdout, stderr }));
      stream.on('data', (data) => { stdout += data.toString(); });
      stream.stderr.on('data', (data) => { stderr += data.toString(); });
    });
  });
}

conn
  .on('ready', async () => {
    for (const command of commands) {
      const result = await exec(command);
      console.log(`\\n$ ${result.command}`);
      if (result.stdout.trim()) console.log(result.stdout.trim());
      if (result.stderr.trim()) console.error(result.stderr.trim());
      console.log(`exit=${result.code}`);
    }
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
