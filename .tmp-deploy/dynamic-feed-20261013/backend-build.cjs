const fs=require('fs'),path=require('path'),ts=require('typescript'),base=__dirname;
const transpile=s=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},reportDiagnostics:true});
fs.mkdirSync(path.join(base,'backend-modified/dist/services'),{recursive:true});fs.mkdirSync(path.join(base,'backend-modified/src/services'),{recursive:true});
for(const name of ['nst-sync.service','event-listener.service']){
 const original=fs.readFileSync(path.join(base,'backend-original',name+'.js'),'utf8'),nl=original.includes('\r\n')?'\r\n':'\n';
 const start=name==='event-listener.service'?original.indexOf("case 'NstFeedProtocol:FeedRequested':"):0;if(start<0)throw Error('Dynamic event branch missing');
 const split=original.indexOf('const newOrder = await',start);if(split<0)throw Error('Creation marker missing');
 const declaration=name==='nst-sync.service'?"const dynamicTier = feedType === 'DYNAMIC' ? await (0, nst_dynamic_tier_1.readNstDynamicTier)(provider, feedProtocolAddress, reqId) : undefined;":"const dynamicTier = feedTypeName === 'DYNAMIC' ? await (0, nst_dynamic_tier_1.readNstDynamicTier)(provider, blockchain_service_1.CONTRACT_ADDRESSES.NST_FEED_PROTOCOL, requestId) : undefined;";
 const addImport=nl+'const nst_dynamic_tier_1 = require("./nst-dynamic-tier");';
 const fee=name==='nst-sync.service'?'feeAmount: feedFeeAmount(feedType),':'feeAmount: feedFeeAmount(feedTypeName),';
 let modified=original.slice(0,split)+declaration+nl+'                '+original.slice(split);
 const feeIndex=modified.indexOf(fee,split);if(feeIndex<0)throw Error('Fee marker missing');modified=modified.slice(0,feeIndex+fee.length)+nl+'                    ...dynamicTier,'+modified.slice(feeIndex+fee.length);
 if(!modified.includes('"use strict";'))throw Error('Missing strict directive');
 modified=modified.replace('"use strict";','"use strict";'+addImport);
 if(modified.replace(addImport,'').replace(declaration+nl+'                ','').replace(nl+'                    ...dynamicTier,','')!==original)throw Error('Backend runtime scope drift');
 fs.writeFileSync(path.join(base,'backend-modified/dist/services',name+'.js'),modified);
 fs.copyFileSync(path.join(base,'backend-stage/src/services',name+'.ts'),path.join(base,'backend-modified/src/services',name+'.ts'));
}
const helper=fs.readFileSync(path.join(base,'backend-stage/src/services/nst-dynamic-tier.ts'),'utf8'),result=transpile(helper);
if(result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('Backend helper compilation failed');
fs.writeFileSync(path.join(base,'backend-modified/dist/services/nst-dynamic-tier.js'),result.outputText);fs.writeFileSync(path.join(base,'backend-modified/src/services/nst-dynamic-tier.ts'),helper);
console.log('BACKEND_RUNTIME_SCOPE_VERIFIED exactly additive dynamic-only tier read; existing runtime byte-equivalent after stripping additions');
