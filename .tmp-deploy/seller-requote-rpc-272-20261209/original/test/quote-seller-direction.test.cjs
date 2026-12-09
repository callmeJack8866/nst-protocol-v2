const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test'),{createRequire}=require('node:module');
const req=createRequire(path.resolve('frontend/package.json')),ts=req('typescript'),React=req('react'),{renderToStaticMarkup}=req('react-dom/server'),root=process.env.QUOTE_DIRECTION_TEST_ROOT||'.',relative='frontend/src/components/QuoteSubmissionConfirmModal.tsx';
function load(file){const m={exports:{}};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText)(n=>n==='./UI'?{ActionButton:({children,disabled,onClick})=>React.createElement('button',{disabled,onClick},children)}:req(n),m,m.exports);return m.exports;}
const ui=load(path.join(root,relative)),props={open:true,confirmed:true,onConfirmedChange:()=>{},onClose:()=>{},onConfirm:()=>{},structure:'期权结构',underlyingName:'农业银行',underlyingCode:'601288',notionalAmount:100,premiumRate:4,marginRate:10};
const render=(direction,extra={})=>renderToStaticMarkup(React.createElement(ui.default,{...props,direction,...extra})).replace(/<!--.*?-->/g,'');
for(const [label,inputs]of[['卖出看涨 Call',[0,'0','Call','CALL','call',' Call ']],['卖出看跌 Put',[1,'1','Put','PUT','put',' Put ']]])for(const input of inputs)test('raw '+JSON.stringify(input)+' renders '+label,()=>{assert.equal(ui.sellerQuoteDirectionLabel(input),label);const html=render(input);assert.match(html,/卖出方向/);assert.ok(html.includes(label));assert.doesNotMatch(html,/买入看涨|买入看跌/);assert.match(html,/履约保证金/);assert.match(html,/1 USDT/);});
for(const value of['',2,'unknown','买入看涨','看跌 Put',undefined,null])test('unknown direction '+JSON.stringify(value)+' is not guessed as Call',()=>{assert.equal(ui.sellerQuoteDirectionLabel(value),'--');assert.doesNotMatch(render(value),/卖出看涨 Call|卖出看跌 Put|买入看涨|买入看跌/);});
for(const variant of[{replaceExistingQuote:true},{error:'RPC test failure'},{submitting:true}])test('requote/error/pending still uses seller direction '+JSON.stringify(variant),()=>{assert.match(render('Put',variant),/卖出看跌 Put/);assert.doesNotMatch(render('Call',variant),/买入看涨/);});
test('closed confirmation remains empty, no transaction callbacks are invoked while rendering',()=>{let writes=0;assert.equal(render('Call',{open:false,onConfirm:()=>writes++}),'');render('Put',{onConfirm:()=>writes++});assert.equal(writes,0);});
function quoteDirectionSurfaces(file, source) {
  const ast = ts.createSourceFile(file + '.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const page = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === file);
  assert.ok(page?.body);
  const uiReturn = page.body.statements.findLast(ts.isReturnStatement);
  assert.ok(uiReturn);
  const payloads = [];
  let direction;
  function walk(n) {
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(ast) === 'QuoteSubmissionConfirmModal') {
      direction = n.attributes.properties.find(p => p.name?.getText(ast) === 'direction').initializer.expression.getText(ast);
    }
    if (ts.isCallExpression(n) && ['submitQuote','createSellerOrder','cancelQuote','acceptQuote','requireTradingChannel'].includes(n.expression.getText(ast))) {
      payloads.push(n.getText(ast));
    }
    ts.forEachChild(n, walk);
  }
  walk(page);
  assert.ok(direction);
  return { direction, payloads, render: uiReturn.getText(ast) };
}
for (const [file, expression] of [['BuyerHall', 'selectedRFQ.direction'], ['SubmitQuotePage', 'order.direction']]) {
  test(file + ' passes raw direction and preserves quote transaction payloads and rendered UI', () => {
    const rel = 'frontend/src/pages/' + file + '.tsx';
    const current = fs.readFileSync(path.join(root, rel), 'utf8');
    const old = fs.readFileSync('.tmp-deploy/quote-seller-direction-20261116/original/' + rel, 'utf8');
    const surfaces = quoteDirectionSurfaces(file, current);
    const expected = old.replace('direction={directionName(' + expression + ')}', 'direction={' + expression + '}');
    assert.equal(surfaces.direction, expression);
    assert.deepEqual(surfaces, quoteDirectionSurfaces(file, expected));
  });
}
test('buyer hall continues showing buyer-facing Call/Put labels outside seller confirmation',()=>{const source=fs.readFileSync(path.join(root,'frontend/src/pages/BuyerHall.tsx'),'utf8');assert.match(source,/if \(normalized === '1' \|\| normalized === 'PUT'\) return '买入看跌'/);assert.match(source,/return '买入看涨'/);});
