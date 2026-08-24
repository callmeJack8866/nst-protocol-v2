const path = require('path');
const { Client } = require('ssh2');
const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.NST_KEEPER_PACKAGE;
const remotePackage = `/tmp/${path.basename(localPackage || 'nst-initial-feed-keeper.tgz')}`;
if (!password || !localPackage) process.exit(2);
const conn = new Client();
const exec = (command) => new Promise((resolve, reject) => conn.exec(command, (err, stream) => {
  if (err) return reject(err);
  let stdout = '', stderr = '';
  stream.on('data', d => stdout += d.toString());
  stream.stderr.on('data', d => stderr += d.toString());
  stream.on('close', code => resolve({ code, stdout, stderr }));
}));
conn.on('ready', () => conn.sftp((err, sftp) => {
  if (err) throw err;
  sftp.fastPut(localPackage, remotePackage, async (putErr) => {
    if (putErr) throw putErr;
    const target = '/home/ubuntu/nst-initial-feed-keeper';
    const command = [
      'set -e',
      `mkdir -p ${target}`,
      `tar -xzf ${remotePackage} -C ${target}`,
      `cd ${target}`,
      'npm install --omit=dev --no-audit --no-fund',
      "key=$(sed -n 's/^BACKEND_PRIVATE_KEY=//p' /opt/feedengine/app/feed-engine-backend/.env | head -1)",
      "if [ -z \"$key\" ]; then key=$(sed -n 's/^NST_FEED_SUBMITTER_PRIVATE_KEY=//p' /opt/feedengine/app/feed-engine-backend/.env | head -1); fi",
      '[ -n "$key" ]',
      'umask 077',
      `printf 'BSC_TESTNET_RPC=https://bsc-testnet-rpc.publicnode.com\\nKEEPER_PRIVATE_KEY=%s\\nDEPLOYED_ADDRESSES_PATH=${target}/deployed-addresses.bscTestnet.uups.json\\nINITIAL_FEED_KEEPER_INTERVAL_MS=60000\\n' "$key" > ${target}/.env`,
      'pm2 delete nst-initial-feed-keeper >/dev/null 2>&1 || true',
      `pm2 start ${target}/runInitialFeedKeeper.js --name nst-initial-feed-keeper --cwd ${target}`,
      'pm2 save',
      'sleep 6',
      'pm2 status nst-initial-feed-keeper',
      'pm2 logs nst-initial-feed-keeper --lines 30 --nostream',
    ].join(' && ');
    const result = await exec(command);
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr.replaceAll(password, '***'));
    conn.end();
    process.exitCode = result.code || 0;
  });
})).on('error', e => { console.error(e.message); process.exit(1); }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });

