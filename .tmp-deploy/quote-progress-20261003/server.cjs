const http = require('http');
const fs = require('fs');
const path = require('path');
const pages = { '/': 'preview.html', '/seller': 'seller-preview.html' };
http.createServer((request, response) => {
  const page = pages[new URL(request.url, 'http://127.0.0.1').pathname];
  if (!page) { response.writeHead(404); response.end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(fs.readFileSync(path.join(__dirname, page)));
}).listen(4186, '127.0.0.1', () => console.log('PREVIEW_READY http://127.0.0.1:4186/'));
