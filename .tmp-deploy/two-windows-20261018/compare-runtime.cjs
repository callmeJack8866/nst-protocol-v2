const fs=require('fs'),path=require('path');
const ts=require('F:/Unstandardized_Products/FeedEngine/feed-engine-backend/node_modules/typescript');
for(const name of ['nst-sync.service','event-listener.service']){
 const source=fs.readFileSync('F:/Unstandardized_Products/FeedEngine/.deploy-tmp/two-windows-20261018/baseline/feed-backend/'+name+'.ts','utf8');
 const result=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,sourceMap:true},fileName:name+'.ts'});
 fs.writeFileSync(path.join(__dirname,'remote-original','compiled-baseline-'+name+'.js'),result.outputText);
}
