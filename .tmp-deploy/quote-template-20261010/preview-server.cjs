const fs=require('fs'),path=require('path'),http=require('http');
const base=__dirname;
require('../../frontend/node_modules/esbuild').buildSync({entryPoints:[path.join(base,'preview.tsx')],outfile:path.join(base,'preview.js'),bundle:true,format:'esm',jsx:'automatic',nodePaths:[path.resolve('frontend/node_modules')]});
const appDirectory=path.resolve('.tmp-deploy/seller-create-20261010/stage/frontend/dist/assets');
const appCSS=fs.readdirSync(appDirectory).find(name=>name.endsWith('.css'));
const files=new Map([['/',path.join(base,'preview.html')],['/preview.js',path.join(base,'preview.js')],['/preview.css',path.join(base,'preview.css')],['/app.css',path.join(appDirectory,appCSS)],['/buyer.png',path.join(base,'references/buyer.png')],['/seller.png',path.join(base,'references/seller.png')]]);
http.createServer((request,response)=>{
 const pathname=new URL(request.url,'http://localhost').pathname;
 if(pathname==='/compare'){
  const view=new URL(request.url,'http://localhost').searchParams.get('view')==='seller'?'seller':'buyer',width=view==='seller'?864:865,height=view==='seller'?518:521;
  response.setHeader('Content-Type','text/html;charset=utf-8');response.end(`<html><body style="margin:0;background:#101820"><div style="display:flex;gap:10px"><img src="/${view}.png" width="${width}" height="${height}"><iframe style="border:0" src="/?view=${view}" width="${width}" height="${height}"></iframe></div></body></html>`);return;
 }
 const file=files.get(pathname);if(!file){response.writeHead(404);response.end('Not found');return;}
 response.setHeader('Content-Type',file.endsWith('.html')?'text/html;charset=utf-8':file.endsWith('.png')?'image/png':file.endsWith('.css')?'text/css':'text/javascript');response.end(fs.readFileSync(file));
}).listen(43410,'127.0.0.1',()=>console.log('QUOTE_TEMPLATE_PREVIEW http://127.0.0.1:43410'));
