const { Client } = require('ssh2');

const command = process.env.REMOTE_COMMAND;
const password = process.env.NST_SERVER_PASSWORD;

if (!command || !password) {
  console.error('Missing REMOTE_COMMAND or NST_SERVER_PASSWORD');
  process.exit(1);
}

const conn = new Client();
conn
  .on('ready', () => {
    conn.exec(command, (error, stream) => {
      if (error) throw error;
      stream.on('data', (data) => process.stdout.write(data));
      stream.stderr.on('data', (data) => process.stderr.write(data));
      stream.on('close', (code) => {
        conn.end();
        process.exitCode = code ?? 0;
      });
    });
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
  });
