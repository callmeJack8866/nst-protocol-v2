const fs=require('fs');const path=require('path');const ts=require('typescript');
const dir=path.join(__dirname,'backend');
const source=fs.readFileSync(path.join(dir,'src/controllers/nst.controller.ts'),'utf8');
const result=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},reportDiagnostics:true});
if(result.diagnostics?.some(x=>x.category===ts.DiagnosticCategory.Error)) throw Error('Controller transpilation failed');
fs.mkdirSync(path.join(dir,'funding-dist/controllers'),{recursive:true});
const original=fs.readFileSync(path.join(__dirname,'original/backend/dist/controllers/nst.controller.js'),'utf8');
const added=/const nst_funding_service_1 = require\("\.\.\/services\/nst-funding.service"\);\r?\n/;
const route=/router\.get\('\/order\/:orderId\/funding'[\s\S]*?\n\}\);\r?\n/;
const importText=result.outputText.match(added)?.[0],routeText=result.outputText.match(route)?.[0];
if(!importText||!routeText)throw Error('Funding additions not found');
// Live dist has a previously patched arbitration lookup not present in live src.
// Preserve that runtime exactly; never replace unrelated routes from stale src.
const compiled=original.replace('const router = (0, express_1.Router)();',`${importText}const router = (0, express_1.Router)();\n${routeText}`).replace(/\/\/# sourceMappingURL=.*\r?\n?/g,'');
fs.writeFileSync(path.join(dir,'funding-dist/controllers/nst.controller.js'),compiled);
const stripped=compiled.replace(added,'').replace(route,'').replace(/\/\/# sourceMappingURL=.*\r?\n?/g,'').replace(/\r\n/g,'\n').trim();
const baseline=original.replace(/\/\/# sourceMappingURL=.*\r?\n?/g,'').replace(/\r\n/g,'\n').trim();
const compact=s=>s.split('\n').filter(x=>x.trim()).join('\n');
if(compact(stripped)!==compact(baseline)) {
 fs.writeFileSync(path.join(__dirname,'controller-stripped.js'),stripped);
 fs.writeFileSync(path.join(__dirname,'controller-baseline.js'),baseline);
 throw Error('Controller contains changes beyond new funding import and route');
}
console.log('CONTROLLER_SCOPE_OK: existing routes byte-equivalent after stripping additive funding route; generated JS verified');
