const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');

const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.FEEDENGINE_FRONTEND_PACKAGE;

if (!password || !localPackage) process.exit(1);

const remotePackage = `/tmp/${path.basename(localPackage)}`;
const remoteBase64 = `${remotePackage}.b64`;
const payload = fs.readFileSync(localPackage).toString('base64');
const chunks = payload.match(/.{1,12000}/g) || [];
const conn = new Client();

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (error, stream) => {
      if (error) return reject(error);
      let stdout = '';
      let stderr = '';
      stream.on('data', (data) => { stdout += data.toString(); });
      stream.stderr.on('data', (data) => { stderr += data.toString(); });
      stream.on('close', (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr || `exit ${code}`)));
    });
  });
}

conn
  .on('ready', async () => {
    try {
      await exec(`: > '${remoteBase64}'`);
      for (let index = 0; index < chunks.length; index += 1) {
        await exec(`printf '%s' '${chunks[index]}' >> '${remoteBase64}'`);
        if ((index + 1) % 10 === 0 || index === chunks.length - 1) {
          console.log(`uploaded ${index + 1}/${chunks.length}`);
        }
      }
      await exec(`base64 -d '${remoteBase64}' > '${remotePackage}'`);
      const escapedPassword = password.replace(/'/g, `'"'"'`);
      const result = await exec(`printf '%s\\n' '${escapedPassword}' | sudo -S bash -lc "set -e; target=/opt/feedengine/app/feed-engine/dist; tar -xzf '${remotePackage}' -C \"\$target\"; chown -R ubuntu:ubuntu \"\$target\"; nginx -t; systemctl reload nginx; grep -o 'index-[A-Za-z0-9_-]*\\.js' \"\$target/index.html\""`);
      process.stdout.write(result.stdout);
      process.stderr.write(result.stderr.replaceAll(password, '***'));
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
