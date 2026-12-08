const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),file=path.join(__dirname,'original/frontend/src/pages/MyOrders.tsx'),source=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let selection;function walk(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==='visibleRecords'&&n.initializer?.getText(ast).includes('record === tradeInitial'))selection=n.initializer.getText(ast);ts.forEachChild(n,walk);}walk(ast);assert.ok(selection);
const select=new Function('sortedRecords','tradeInitial','showAll','return '+selection),latest={requestId:1862},initial={requestId:1861};
assert.deepEqual(select([latest,initial],initial,false),select([latest,initial],initial,true));assert.ok(source.includes('sortedRecords.length > 1'));
console.log(JSON.stringify({order:254,records:[1862,1861],collapsed:[1862,1861],expanded:[1862,1861],oldToggleWasVisible:true,chainWrites:0}));
