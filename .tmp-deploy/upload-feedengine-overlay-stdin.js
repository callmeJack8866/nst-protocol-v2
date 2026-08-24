const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');

const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.FEEDENGINE_FRONTEND_PACKAGE;

if (!password || !localPackage) {
  console.error('Missing NST_SERVER_PASSWORD or FEEDENGINE_FRONTEND_PACKAGE');
  process.exit(1);
}

const remotePackage = `/tmp/${path.basename(localPackage)}`;
const conn = new Client();

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (error, stream) => {
      if (error) return reject(error);
      let stdout = '';
      let stderr = '';
      stream.on('data', (data) => { stdout += data.toString(); });
      stream.stderr.on('data', (data) => { stderr += data.toString(); });
      stream.on('close', (code) => resolve({ code, stdout, stderr }));
    });
  });
}

function uploadViaStdin() {
  return new Promise((resolve, reject) => {
    conn.exec(`cat > '${remotePackage}'`, (error, stream) => {
      if (error) return reject(error);
      stream.stderr.on('data', (data) => process.stderr.write(data));
      stream.on('close', (code) => code === 0 ? resolve() : reject(new Error(`upload exited ${code}`)));
      fs.createReadStream(localPackage).on('error', reject).pipe(stream);
    });
  });
}

conn
  .on('ready', async () => {
    try {
      await uploadViaStdin();
      const escapedPassword = password.replace(/'/g, `'"'"'`);
      const command = `printf '%s\\n' '${escapedPassword}' | sudo -S bash -lc "set -e; target=/opt/feedengine/app/feed-engine/dist; tar -xzf '${remotePackage}' -C \"\$target\"; chown -R ubuntu:ubuntu \"\$target\"; nginx -t; systemctl reload nginx; grep -o 'index-[A-Za-z0-9_-]*\\.js' \"\$target/index.html\""`;
      const result = await exec(command);
      process.stdout.write(result.stdout);
      process.stderr.write(result.stderr.replaceAll(password, '***'));
      if (result.code !== 0) process.exitCode = result.code;
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally {
      conn.end();
    }
  })
  .on('error', (error) => {
    console.error(error.message);
    process.exit(1);
  })
  .connect({
    host: '165.154.40.91',
    port: 22,
    username: 'ubuntu',
    password,
    readyTimeout: 20000,
    keepaliveInterval: 5000,
  });
