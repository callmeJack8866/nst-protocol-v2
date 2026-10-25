const fs=require('fs'),path=require('path'),crypto=require('crypto');
async function main(){
 const base='http://165.154.40.91/nst/';
 const r=await fetch(base,{signal:AbortSignal.timeout(8000)});if(r.status!==200)throw Error('HTML HTTP '+r.status);
 const html=await r.text(),m=html.match(/src="([^"]+\.js)"/);if(!m)throw Error('Bundle missing');
 const url=new URL(m[1],base),b=await fetch(url,{signal:AbortSignal.timeout(8000)});if(b.status!==200)throw Error('Bundle HTTP '+b.status);
 const raw=Buffer.from(await b.arrayBuffer()),file=path.join(__dirname,'stage/frontend/dist/assets',url.pathname.split('/').at(-1));
 if(!raw.equals(fs.readFileSync(file)))throw Error('Served bundle mismatch');
 const sha=crypto.createHash('sha256').update(raw).digest('hex');
 const result={htmlStatus:r.status,bundleStatus:b.status,bundle:url.pathname,sha256:sha,servedMatchesLocal:true};
 console.log(JSON.stringify(result));fs.writeFileSync(path.join(__dirname,'served-frontend.json'),JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
