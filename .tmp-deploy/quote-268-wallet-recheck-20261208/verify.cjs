// Replay real published Buyer Hall handlers with a disconnected, fake wallet.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../..');
const req = createRequire(path.join(root, 'frontend/package.json'));
const ts = req('typescript');
const { BrowserProvider, Contract, FetchRequest, JsonRpcProvider } = req('ethers');
const expected = '你已取消签名，本次操作未提交';
const latestTag = 'wallet-cancel-signature-20261208';
const priorTag = 'buyer-quote-manual-refresh-20261208';
const raw = { code: 4001, message: 'MetaMask Tx Signature: User denied transaction signature.', data: { location: 'confirmation', cause: null } };
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const result = { scope: 'Buyer Hall RFQ #268 / quote #168 seller cancels signature, no chain writes',
  command: [process.execPath, ...process.argv.slice(1)], commands: [], actualWalletCalls: 0, broadcasts: 0 };
function release(tag) {
  const folder = path.join(root, '.tmp-deploy', tag);
  const check = JSON.parse(fs.readFileSync(path.join(folder, 'verification.json'), 'utf8'));
  assert.equal(check.verified, true);
  const asset = check.manifest.find(x => /^assets\/index-.*\.js$/.test(x.file));
  assert.ok(asset);
  const copy = path.join(folder, 'public-after', asset.file);
  assert.equal(hash(copy), asset.sha256);
  return { asset, copy };
}
function get(url, name) {
  const file = path.join(__dirname, name);
  const args = ['--noproxy', '*', '-fsSL', '--compressed', '--connect-timeout', '6', '--max-time', '20', '-D', '-', '-o', file, url];
  const p = spawnSync('curl.exe', args, { cwd: root, encoding: 'utf8', timeout: 30000 });
  result.commands.push({ cmd: 'curl.exe', args, stdout: p.stdout, stderr: p.stderr, exitStatus: p.status });
  assert.equal(p.status, 0, p.stderr);
  return { file, headers: p.stdout };
}
function checkLive(prior, current) {
  assert.notEqual(prior.asset.sha256, current.asset.sha256);
  result.routes = [
    ['http://165.154.40.91/nst/buyer-hall', 'hall-from-http.html'],
    ['https://165.154.40.91/nst/buyer-hall', 'hall.html'],
    ['https://165.154.40.91/nst/orders', 'orders.html'],
  ].map(([url, name]) => {
    const { file, headers } = get(url, name);
    const body = fs.readFileSync(file, 'utf8');
    assert.ok(body.includes('/nst/' + current.asset.file));
    assert.ok(!body.includes(prior.asset.file));
    assert.match(headers, /HTTP\/1\.1 200 OK/);
    assert.match(headers, /Cache-Control: no-cache, no-store, must-revalidate/i);
    if (url.startsWith('http:')) assert.match(headers, /HTTP\/1\.1 308 Permanent Redirect/);
    return { url, bundle: current.asset.file, headers };
  });
  const { file } = get('https://165.154.40.91/nst/' + current.asset.file, path.basename(current.asset.file));
  assert.equal(hash(file), current.asset.sha256);
  result.publicBundle = current.asset;
  result.priorBundle = prior.asset;
  return file;
}
function extract(file, isNew) {
  const content = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const declarations = new Map();
  function walk(n) {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const init = n.initializer;
      if (ts.isArrowFunction(init) && init.body.getText(tree).includes('取消报价失败，请稍后重试。')) {
        declarations.set('hall', init.getText(tree));
      }
      if (ts.isCallExpression(init) && init.arguments.length && ts.isArrowFunction(init.arguments[0])
        && init.arguments[0].body.getText(tree).includes('Cancel quote failed')) {
        declarations.set('hook', init.arguments[0].getText(tree));
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(tree);
  assert.ok(declarations.get('hall') && declarations.get('hook'));
  let prelude = '';
  if (isNew) {
    // Each minified identifier below is tied to the verified bundle hash.
    const first = tree.statements.find(statement => statement.getText(tree).includes('const _4="' + expected + '"'));
    const last = tree.statements.find(statement => ts.isFunctionDeclaration(statement) && statement.name?.text === 'Hg');
    assert.ok(first && last);
    prelude = content.slice(first.getStart(tree), last.getEnd());
    assert.match(prelude, /class eo extends Error/);
    assert.match(declarations.get('hook'), /await Hg\(\(\)=>\w+\.cancelQuote\(/);
    assert.match(declarations.get('hall'), /instanceof eo/);
  }
  return { hall: declarations.get('hall'), hook: declarations.get('hook'), prelude };
}
async function replay(runtime, walletError) {
  const calls = [], toasts = [], formErrors = [], hookErrors = [];
  const quote = { quoteId: 168, orderId: 268, premiumRate: 490, status: 0 };
  const make = new Function('wire', runtime.prelude + `
    const submit = ((h,b,N) => (${runtime.hook}))(
      active => wire.calls.push(['loading', active]), message => wire.hookErrors.push(message),
      async () => ({optionsCore:{cancelQuote: async id => {wire.calls.push(['fakeWalletReject',id]);throw wire.walletError}}})
    );
    return ((tn,f,cy,my,t,Kt,b,Fe,N,nn) => (${runtime.hall}))(
      message=>wire.formErrors.push(message), async id=>{wire.calls.push(['quotes',id]);return [wire.quote]},
      quotes=>quotes[0], quotes=>quotes[0], 'fixture-seller',
      id=>wire.calls.push(['cancelling',id]), submit, ()=>wire.calls.push(['refreshDetail']),
      (type,message)=>wire.toasts.push({type,message}), async()=>wire.calls.push(['reloadHall'])
    );`);
  const success = await make({ calls, toasts, formErrors, hookErrors, quote, walletError })({ orderId: 268 });
  assert.equal(success, false);
  assert.deepEqual(calls, [['quotes',268],['cancelling',168],['loading',true],['fakeWalletReject',168],['loading',false],['cancelling',null]]);
  return { toasts, formErrors, hookErrors, calls, submitted: false };
}
async function chainState() {
  const url = 'https://bsc-testnet-rpc.publicnode.com';
  const request = new FetchRequest(url);
  request.timeout = 6500;
  request.setThrottleParams({ maxAttempts: 1 });
  const rpc = new JsonRpcProvider(request, 97, { staticNetwork: true, batchMaxCount: 1 });
  const { OptionsCore } = require('../../deployed-addresses.bscTestnet.uups.json');
  const { core } = require('../../services/trade-alerts/src/generated/abi.json');
  try {
    const [hex, block] = await Promise.all([rpc.send('eth_chainId', []), rpc.getBlock('latest')]);
    assert.equal(Number(hex), 97);
    assert.ok(block);
    const contract = new Contract(OptionsCore, core, rpc);
    const [order, quotes] = await Promise.all([
      contract.getOrder(268, { blockTag: block.number }), contract.getQuotes(268, { blockTag: block.number }),
    ]);
    const state = { url, chainId: Number(hex), block: block.number, timestamp: block.timestamp, core: OptionsCore,
      orderId: Number(order.orderId), orderStatus: Number(order.status),
      quotes: quotes.map(q => ({ quoteId: Number(q.quoteId), status: Number(q.status),
        premiumRateBp: Number(q.premiumRate), createdAt: Number(q.createdAt), expiresAt: Number(q.expiresAt) })) };
    assert.equal(state.orderId, 268);
    assert.equal(state.orderStatus, 10);
    assert.deepEqual(state.quotes.map(q => [q.quoteId, q.status]), [[168,4],[169,2]]);
    return state;
  } finally {
    rpc.destroy();
  }
}
(async () => {
  const prior = release(priorTag), current = release(latestTag);
  const file = checkLive(prior, current);
  const fixture = new BrowserProvider({ request: async () => { throw Error('fixture must not call a real wallet'); } });
  const ethersError = fixture.getRpcError({ id: 1, method: 'eth_sendTransaction', jsonrpc: '2.0', params: [] }, { id: 1, error: raw });
  fixture.destroy();
  assert.equal(ethersError.code, 'ACTION_REJECTED');
  assert.equal(ethersError.reason, 'rejected');
  result.previousBundleReplay = await replay(extract(prior.copy, false), ethersError);
  assert.equal(result.previousBundleReplay.toasts[0].type, 'error');
  assert.match(result.previousBundleReplay.toasts[0].message, /user rejected action[\s\S]*ACTION_REJECTED/i);
  const newRuntime = extract(file, true);
  result.liveBundleReplay = await replay(newRuntime, ethersError);
  result.liveBundleRaw4001Replay = await replay(newRuntime, raw);
  for (const recheck of [result.liveBundleReplay, result.liveBundleRaw4001Replay]) {
    assert.deepEqual(recheck.toasts, [{ type: 'info', message: expected }]);
    assert.deepEqual(recheck.formErrors, ['']);
  }
  result.chainState = await chainState();
  result.exitStatus = 0;
  console.log(JSON.stringify({ current: result.publicBundle.file, previous: result.priorBundle.file,
    beforeToast: result.previousBundleReplay.toasts[0].type, afterToast: result.liveBundleReplay.toasts[0],
    chain: result.chainState, broadcasts: 0 }, null, 2));
})().catch(error => {
  result.exitStatus = 1;
  result.error = error.message;
  console.error(error);
  process.exitCode = 1;
}).finally(() => fs.writeFileSync(path.join(__dirname, 'verification.json'), JSON.stringify(result, null, 2) + '\n'));
