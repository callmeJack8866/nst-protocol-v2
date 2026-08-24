const path = require("path");
const { Client } = require("ssh2");

const password = process.env.NST_SERVER_PASSWORD;
const localPackage = process.env.FEEDENGINE_BACKEND_PACKAGE;
const remotePackage = `/tmp/${path.basename(localPackage || "feedengine-backend.tgz")}`;

if (!password || !localPackage) {
  console.error("Missing NST_SERVER_PASSWORD or FEEDENGINE_BACKEND_PACKAGE");
  process.exit(1);
}

const conn = new Client();

function shellQuote(value) {
  return value.replace(/'/g, "'\"'\"'");
}

function sudo(command) {
  return `printf '%s\\n' '${shellQuote(password)}' | sudo -S bash -lc '${shellQuote(command)}'`;
}

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (error, stream) => {
      if (error) return reject(error);
      let stdout = "";
      let stderr = "";
      stream.on("data", (data) => {
        stdout += data.toString();
      });
      stream.stderr.on("data", (data) => {
        stderr += data.toString();
      });
      stream.on("close", (code) => resolve({ code, stdout, stderr }));
    });
  });
}

function upload() {
  return new Promise((resolve, reject) => {
    conn.sftp((error, sftp) => {
      if (error) return reject(error);
      sftp.fastPut(localPackage, remotePackage, (putError) => {
        if (putError) return reject(putError);
        resolve();
      });
    });
  });
}

conn
  .on("ready", async () => {
    await upload();
    const command = [
      "set -e",
      "target=/opt/feedengine/app/feed-engine-backend",
      'backup="$target/dist.backup-$(date +%Y%m%d-%H%M%S)"',
      'if [ -d "$target/dist" ]; then mv "$target/dist" "$backup"; fi',
      `tar -xzf '${shellQuote(remotePackage)}' -C "$target"`,
      'chown -R ubuntu:ubuntu "$target/dist" "$target/prisma"',
      "su - ubuntu -c 'cd /opt/feedengine/app/feed-engine-backend && npx prisma db push --schema prisma/schema.production.prisma'",
      "su - ubuntu -c 'pm2 restart feedengine-backend --update-env'",
      "sleep 3",
      "curl -fsS http://127.0.0.1:3001/health",
    ].join("; ");
    const result = await exec(sudo(command));
    console.log(result.stdout.trim());
    if (result.stderr.trim()) {
      console.error(result.stderr.trim().replaceAll(password, "***"));
    }
    conn.end();
    if (result.code !== 0) process.exit(result.code);
  })
  .on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  })
  .connect({
    host: "165.154.40.91",
    port: 22,
    username: "ubuntu",
    password,
    readyTimeout: 20000,
  });
