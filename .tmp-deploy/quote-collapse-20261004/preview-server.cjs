const fs = require('fs'), path = require('path'), http = require('http');
const { createRequire } = require('module');
const req = createRequire(path.resolve('frontend/package.json'));
const base = __dirname;
req('esbuild').buildSync({ entryPoints: [path.join(base, 'preview.tsx')], outfile: path.join(base, 'preview.js'), bundle: true, format: 'esm', jsx: 'automatic', nodePaths: [path.resolve('frontend/node_modules')], sourcemap: false });
const cssFile = fs.readdirSync('frontend/dist/assets').find(f => f.endsWith('.css'));
const files = new Map([['/', path.join(base, 'preview.html')], ['/app.css', path.resolve('frontend/dist/assets', cssFile)], ['/preview.js', path.join(base, 'preview.js')], ['/preview.css', path.join(base, 'preview.css')]]);
http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  const file = files.get(pathname);
  if (!file) { response.writeHead(404); response.end('Not found'); return; }
  response.setHeader('Content-Type', file.endsWith('.html') ? 'text/html;charset=utf-8' : file.endsWith('.css') ? 'text/css' : 'text/javascript');
  response.end(fs.readFileSync(file));
}).listen(43405, '127.0.0.1', () => console.log('QUOTE_COLLAPSE_PREVIEW http://127.0.0.1:43405'));
