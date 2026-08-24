const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');

const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.FEEDENGINE_FRONTEND_PACKAGE;
if (!password || !localPackage) process.exit(1);

const remotePackage = `/tmp/${path.basename(localPackage)}`;
const payload = fs.readFileSync(localPackage).toString('base64');
const chunks = payload.match(/.{1,1000}/g) || [];
const startIndex = Math.max(0, Number(process.env.FEEDENGINE_UPLOAD_START || 0));

function run(command) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    conn
      .on('ready', () => {
        conn.exec(command, (error, stream) => {
          if (error) {
            conn.end();
            return reject(error);
          }
          let stdout = '';
          let stderr = '';
          stream.on('data', (data) => { stdout += data.toString(); });
          stream.stderr.on('data', (data) => { stderr += data.toString(); });
          stream.on('close', (code) => {
            conn.end();
            code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr || `exit ${code}`));
          });
        });
      })
      .on('error', reject)
      .connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 12000 });
  });
}

(async () => {
  if (startIndex === 0) await run(`rm -f '${remotePackage}'.part-*`);
  for (let start = startIndex; start < chunks.length; start += 10) {
    const batch = chunks.slice(start, start + 10);
    await Promise.all(batch.map((chunk, offset) => {
      const index = start + offset;
      const part = `${remotePackage}.part-${String(index).padStart(3, '0')}`;
      return run(`printf '%s' '${chunk}' > '${part}'`);
    }));
    console.log(`uploaded ${Math.min(start + batch.length, chunks.length)}/${chunks.length}`);
  }
  await run(`set -o pipefail; cat '${remotePackage}'.part-* | base64 -d > '${remotePackage}.tmp' && test -s '${remotePackage}.tmp' && mv '${remotePackage}.tmp' '${remotePackage}'`);
  const escapedPassword = password.replace(/'/g, `'"'"'`);
  const result = await run(`printf '%s\\n' '${escapedPassword}' | sudo -S bash -lc "set -e; tar -xzf '${remotePackage}' -C /opt/feedengine/app/feed-engine; chown -R ubuntu:ubuntu /opt/feedengine/app/feed-engine; cd /opt/feedengine/app/feed-engine; sudo -u ubuntu npm run build; nginx -t; systemctl reload nginx; grep -o 'index-[A-Za-z0-9_-]*\\.js' /opt/feedengine/app/feed-engine/dist/index.html; rm -f '${remotePackage}'.part-*"`);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr.replaceAll(password, '***'));
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
