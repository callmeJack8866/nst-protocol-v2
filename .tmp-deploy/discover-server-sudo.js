const { Client } = require('ssh2');

const conn = new Client();
const password = process.env.NST_SERVER_PASSWORD;

function sudo(command) {
  const escaped = command.replace(/'/g, "'\"'\"'");
  return `printf '%s\\n' '${password.replace(/'/g, "'\"'\"'")}' | sudo -S bash -lc '${escaped}'`;
}

const commands = [
  sudo('nginx -T | grep -E "server_name|root |alias |listen " | head -160'),
  sudo('find /var/www /usr/share/nginx /opt /home/ubuntu -maxdepth 5 \\( -name index.html -o -name package.json -o -name dist -o -name assets \\) 2>/dev/null | head -200'),
  sudo('ls -la /var/www/html; ls -la /opt; ls -la /usr/share/nginx/html 2>/dev/null || true'),
  sudo('find /etc/nginx -type f -maxdepth 3 -print -exec sed -n "1,160p" {} \\; 2>/dev/null | head -260'),
];

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, { pty: false }, (err, stream) => {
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
      console.log(`\\n$ ${result.command.replace(password, '***')}`);
      if (result.stdout.trim()) console.log(result.stdout.trim());
      if (result.stderr.trim()) console.error(result.stderr.trim().replace(password, '***'));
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
