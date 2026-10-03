const fs = require('fs');
const path = require('path');
const { Client } = require('ssh2');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const book = require('../../deployed-addresses.bscTestnet.uups.json');
const doc = fs.readFileSync(path.resolve(__dirname, '../../contracts/临时服务器.md'), 'utf8').split(/\r?\n/).map((line) => line.trim());
const password = doc[doc.indexOf('密码') + 1];
const bundle = path.resolve(__dirname, 'margin-service.cjs');
const remoteDir = '/home/ubuntu/nst-margin-keeper';
const environment = {
  BSC_TESTNET_RPC: process.env.BSC_TESTNET_RPC,
  PRIVATE_KEY: process.env.PRIVATE_KEY,
  OPTIONS_CORE_ADDRESS: book.OptionsCore,
  OPTIONS_SETTLEMENT_ADDRESS: book.OptionsSettlement,
  MARGIN_CALL_MANAGER_ADDRESS: book.MarginCallManager,
  MARGIN_RISK_READER_ADDRESS: book.MarginRiskReader,
  FEED_PROTOCOL_ADDRESS: book.FeedProtocol,
  VOLUME_BASED_FEED_ADDRESS: book.VolumeBasedFeed,
};
if (!password || !fs.existsSync(bundle) || Object.values(environment).some((value) => !value)) throw new Error('Missing deploy input');
const envText = Object.entries(environment).map(([key, value]) => `${key}=${value}`).join('\n') + '\n';

const conn = new Client();
const exec = (command) => new Promise((resolve, reject) => {
  conn.exec(command, (error, stream) => {
    if (error) return reject(error);
    let output = '';
    stream.on('data', (chunk) => { output += chunk.toString(); });
    stream.stderr.on('data', (chunk) => { output += chunk.toString(); });
    stream.on('close', (code) => code === 0 ? resolve(output) : reject(new Error(`Remote exit ${code}: ${output}`)));
  });
});
conn.on('ready', async () => {
  try {
    await exec(`mkdir -p ${remoteDir} && chmod 700 ${remoteDir}`);
    await new Promise((resolve, reject) => conn.sftp((error, sftp) => {
      if (error) return reject(error);
      sftp.fastPut(bundle, `${remoteDir}/margin-service.cjs`, (putError) => {
        if (putError) return reject(putError);
        const stream = sftp.createWriteStream(`${remoteDir}/.env`, { flags: 'w', mode: 0o600 });
        stream.on('error', reject);
        stream.on('close', resolve);
        stream.end(envText);
      });
    }));
    const result = await exec(`cd ${remoteDir} && chmod 600 .env && (pm2 describe nst-margin-keeper >/dev/null 2>&1 && pm2 restart nst-margin-keeper --update-env || pm2 start margin-service.cjs --name nst-margin-keeper --cwd ${remoteDir} --time) && pm2 save`);
    console.log(result);
    conn.end();
  } catch (error) {
    console.error(error.message);
    conn.end();
    process.exitCode = 1;
  }
}).on('error', (error) => { console.error(error.message); process.exitCode = 1; }).connect({ host: '165.154.40.91', port: 22, username: 'ubuntu', password, readyTimeout: 20000 });
