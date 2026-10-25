const fs=require('fs'),path=require('path'),http=require('http'),base=__dirname;
require('../../frontend/node_modules/esbuild').buildSync({entryPoints:[path.join(base,'preview.tsx')],outfile:path.join(base,'preview.js'),bundle:true,format:'esm',jsx:'automatic',nodePaths:[path.resolve('frontend/node_modules')]});
const cssDir=path.resolve('.tmp-deploy/dynamic-feed-20261013/stage/frontend/dist/assets'),css=fs.readdirSync(cssDir).find(name=>name.endsWith('.css'));
http.createServer((req,res)=>{const name=new URL(req.url,'http://localhost').pathname;
 const file=name==='/preview.js'?path.join(base,'preview.js'):name==='/app.css'?path.join(cssDir,css):null;
 if(file){res.setHeader('Content-Type',name.endsWith('.css')?'text/css':'text/javascript');res.end(fs.readFileSync(file));return;}
 res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>动态喂价二次确认预览</title><link rel="stylesheet" href="/app.css"><div id="root"></div><script type="module" src="/preview.js"></script></html>');
}).listen(Number(process.env.PREVIEW_PORT||43414),'127.0.0.1',()=>console.log('DYNAMIC_PREVIEW http://127.0.0.1:'+(process.env.PREVIEW_PORT||43414)));
