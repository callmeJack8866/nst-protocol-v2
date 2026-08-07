const fs = require('fs');
const path = require('path');

const packagePath = process.argv[2];
if (!packagePath) {
  console.error('Usage: node upload-frontend-from-server-doc.js <frontend-package>');
  process.exit(1);
}

const serverDoc = path.resolve(__dirname, '..', 'contracts', '临时服务器.md');
const lines = fs.readFileSync(serverDoc, 'utf8').split(/\r?\n/).map((line) => line.trim());
const passwordLabel = lines.indexOf('密码');
const password = passwordLabel >= 0 ? lines[passwordLabel + 1] : '';
if (!password) {
  console.error('Server password is missing from contracts/临时服务器.md');
  process.exit(1);
}

process.env.NST_SERVER_PASSWORD = password;
process.env.NST_FRONTEND_PACKAGE = path.resolve(packagePath);
require('./upload-frontend');
