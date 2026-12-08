const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const React = req('react');
const ts = req('typescript');
const { renderToStaticMarkup } = req('react-dom/server');

function renderScale(snapshot, file = path.resolve('frontend/src/pages/MyOrders.tsx')) {
  const ast = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = ['formatPercentFromBp', 'MarginRiskScale'];
  const source = names.map(name => ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(ast)).join('\n');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } });
  const Component = new Function('React', `${outputText}; return MarginRiskScale;`)(React);
  return renderToStaticMarkup(React.createElement(Component, { snapshot }));
}

const fixture = { liquidationRateBp: 100, marginCallRateBp: 500, initialMarginRateBp: 4000, currentMarginRateBp: 2387, riskStatus: 'normal' };
const labels = html => [...html.matchAll(/data-margin-scale-label="([\w]+)"/g)].map(match => match[1]);
const dot = (html, name) => html.match(new RegExp(`<span[^>]*data-margin-scale-point="${name}"[^>]*>`))?.[0];
const position = (html, name) => Number(dot(html, name)?.match(/left:([\d.]+)%/)?.[1]);
const fill = html => Number(html.match(/data-margin-scale-fill="true"[^>]*width:([\d.]+)%/)?.[1]);

if (require.main === module) {
  const { test } = require('node:test');
  const file = process.env.MARGIN_SCALE_SOURCE;
  if (process.argv.includes('--baseline')) {
    const html = renderScale(fixture, file);
    assert.match(html, /<div>初始保证金率<\/div>.*40\.00%.*<div>当前点<\/div>.*23\.87%/);
    console.log('BASELINE_CONFIRMED: 40.00% is left of 23.87% in the legend; track and labels disagree');
  } else {
    test('the screenshot case sorts 23.87% before 40.00% and pins the green dot to the fill end', () => {
      const html = renderScale(fixture, file);
      assert.deepEqual(labels(html), ['liquidation', 'marginCall', 'current', 'initial']);
      assert.equal(position(html, 'current'), 2387 / 4000 * 100);
      assert.equal(position(html, 'initial'), 100);
      assert.equal(fill(html), position(html, 'current'));
      assert.match(dot(html, 'current'), /bg-emerald-400.*title="当前点 23\.87%"/);
      assert.match(dot(html, 'initial'), /bg-slate-400.*title="初始保证金率 40\.00%"/);
    });
    test('current position and legend follow real values below, inside, above and equal to the risk thresholds', () => {
      for (const [bp, status, order, tone] of [
        [0, 'liquidation', ['current', 'liquidation', 'marginCall', 'initial'], 'rose-500'],
        [350, 'margin_call', ['liquidation', 'current', 'marginCall', 'initial'], 'orange-400'],
        [500, 'margin_call_timeout', ['liquidation', 'marginCall', 'current', 'initial'], 'orange-400'],
        [4000, 'normal', ['liquidation', 'marginCall', 'initial', 'current'], 'emerald-400'],
        [5200, 'normal', ['liquidation', 'marginCall', 'initial', 'current'], 'emerald-400'],
      ]) {
        const html = renderScale({ ...fixture, currentMarginRateBp: bp, riskStatus: status }, file);
        assert.deepEqual(labels(html), order);
        const coordinates = order.map(key => position(html, key));
        assert.ok(coordinates.every((value, idx) => value >= 0 && value <= 100 && (!idx || coordinates[idx - 1] <= value)));
        assert.equal(fill(html), position(html, 'current'));
        assert.ok(dot(html, 'current').includes(`bg-${tone}`));
        if (status === 'liquidation') assert.match(dot(html, 'liquidation'), /bg-rose-500/);
        if (status.startsWith('margin_call')) assert.match(dot(html, 'marginCall'), /bg-orange-400/);
      }
    });
  }
}

module.exports = { renderScale, fixture };
