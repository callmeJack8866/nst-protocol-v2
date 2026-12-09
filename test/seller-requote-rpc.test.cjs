const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const req = createRequire(path.resolve('frontend/package.json'));
const root = process.env.REQUOTE_SOURCE_ROOT || '.';
const mod = { exports: {} };
const bundle = req('esbuild').buildSync({ entryPoints: [path.join(root, 'frontend/src/services/sellerRequoteRead.ts')],
  bundle: true, write: false, platform: 'node', format: 'cjs', external: ['ethers'] }).outputFiles[0].text;
new Function('require', 'module', 'exports', bundle)(req, mod, mod.exports);
const { createSellerRequoteReader, RequoteReadUnavailable } = mod.exports;
const status = n => Object.assign(new Error(`HTTP ${n}`), { status: n });
const block = { number: 123, timestamp: 1796772570 };
const src = (fn, network = 97, head = block) => ({ chainId: async () => network, head: async () => head, read: fn });

test('two limited endpoints fall back once to the third: same block, exact order and quote; repeated clicks share one read', async () => {
  const seen = [];
  const slow = name => src(async (...args) => { seen.push([name, ...args]); throw status(429); });
  const read = createSellerRequoteReader(97, [slow('primary'), slow('public'), src(async (...args) => {
    seen.push(['fallback', ...args]); return { order: 272, quote: 174 };
  })]);
  const once = read(272, 174), repeated = read(272, 174);
  assert.strictEqual(repeated, once);
  assert.deepEqual(await once, { order: 272, quote: 174, block });
  assert.deepEqual(seen, ['primary', 'public', 'fallback'].map(name => [name, 272, 174, 123]));
  await read(272, 174);
  assert.deepEqual(seen.at(-1), ['fallback', 272, 174, 123]);
  assert.equal(seen.length, 4);
});

test('all 429 yields a single recoverable read failure without pretending that a quote changed or an order is empty', async () => {
  let sent = 0;
  const read = createSellerRequoteReader(97, [src(async () => { sent++; throw status(429); })]);
  for (let i = 0; i < 3; i++) await assert.rejects(read(272, 174), error => error instanceof RequoteReadUnavailable && /无需刷新整页/.test(error.message));
  assert.equal(sent, 1);
});

test('wrong chain and a block older than the cancellation receipt are never used', async () => {
  const forbid = () => assert.fail('unverified snapshot should not read quotes');
  const read = createSellerRequoteReader(97, [src(forbid, 56), src(forbid), src(async (id, quote, height) => ({ id, quote, height }), 97, { ...block, number: 124 })]);
  assert.deepEqual(await read(272, 174, 124), { id: 272, quote: 174, height: 124, block: { ...block, number: 124 } });
  const source = fs.readFileSync(path.join(root, 'frontend/src/pages/BuyerHall.tsx'), 'utf8');
  assert.match(source, /readRequoteTarget\(replacementTarget, cancelledExistingQuote, cancellationBlock\)/);
  assert.match(source, /cancellationBlock = Number\(receipt\?\.blockNumber/);
});
