const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const ops = path.resolve(__dirname, '../https-ip-20261025');
const report = path.join(__dirname, 'verification.json');
const v = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')) : { scope: 'Canonical HTTPS redirect for NST web paths only', commands: [] };
const sha = data => createHash('sha256').update(data).digest('hex');
const save = () => fs.writeFileSync(report, JSON.stringify(v, null, 2));
function run(command, args, expected = 0) {
  const r = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 });
  v.commands.push({ command, args, cwd: root, stdout: r.stdout, stderr: r.stderr, exitStatus: r.status });
  save();
  assert.equal(r.status, expected, r.stderr || r.stdout);
  return r.stdout;
}
const mode = process.argv[2];
const before = fs.readFileSync(path.join(__dirname, 'original.conf'), 'utf8').replaceAll('\r\n', '\n');
const after = fs.readFileSync(path.join(__dirname, 'feedengine.conf'), 'utf8').replaceAll('\r\n', '\n');
const rule = 'if ($scheme = http) { return 308 https://165.154.40.91$request_uri; }';
const reconstruct = after
  .replace('location = /nst { return 308 https://165.154.40.91/nst/$is_args$args; }', 'location = /nst { return 301 /nst/; }')
  .replaceAll('        ' + rule + '\n', '')
  .replace('location = /nst/ {\n        rewrite ^ /nst/index.html last;\n    }', 'location = /nst/ { rewrite ^ /nst/index.html last; }');
assert.equal(reconstruct.trimEnd(), before.trimEnd(), 'outside NST entry blocks changed');
assert.equal(after.split(rule).length - 1, 3);

function probe(scheme, uri, name) {
  const headers = path.join(__dirname, mode.slice(2) + '-' + name + '.headers');
  const body = path.join(__dirname, mode.slice(2) + '-' + name + '.body');
  run('curl.exe', ['--noproxy', '*', '-sS', '--connect-timeout', '4', '--max-time', '10', '--retry', '1', '-D', headers, '-o', body, scheme + '://165.154.40.91' + uri]);
  const header = fs.readFileSync(headers, 'utf8');
  const status = Number(header.match(/^HTTP\/[\d.]+ (\d+)/m)?.[1]);
  return { status, headers: header, location: header.match(/^Location:\s*(.+)\r?$/mi)?.[1].trim(), bodySha256: sha(fs.readFileSync(body)) };
}

if (mode === '--before' || mode === '--after') {
  const results = [];
  for (const [i, uri] of ['/nst/market', '/nst/orders?chainId=97&orderId=240&task=margin', '/nst', '/nst/?source=old', '/nst/index.html', '/nst/assets/index-C7DsKx5m.js'].entries()) {
    const result = probe('http', uri, 'http-' + i);
    results.push({ uri, ...result });
    if (mode === '--after') {
      assert.equal(result.status, 308, uri);
      assert.equal(result.location, 'https://165.154.40.91' + (uri === '/nst' ? '/nst/' : uri), uri);
    } else {
      assert.equal(result.status, uri === '/nst' ? 301 : 200, uri);
    }
  }
  for (const [i, uri] of ['/nst/market', '/nst/orders', '/'].entries()) {
    const result = probe(uri === '/' ? 'http' : 'https', uri, 'content-' + i);
    assert.equal(result.status, 200);
    results.push({ uri, scheme: uri === '/' ? 'http' : 'https', ...result });
  }
  v[mode.slice(2)] = results;
  if (mode === '--after') {
    for (const original of v.before.filter(x => x.scheme)) {
      const modified = results.find(x => x.uri === original.uri && x.scheme === original.scheme);
      assert.equal(modified.bodySha256, original.bodySha256, 'served app changed');
    }
    v.remote = JSON.parse(fs.readFileSync(path.join(ops, 'deploy-http-entry-20261108.json'), 'utf8'));
    assert.equal(v.remote.exitStatus, 0);
    v.verified = true;
  }
  save();
  console.log(mode + ' verified');
} else if (mode === '--package') {
  fs.copyFileSync(path.join(__dirname, 'feedengine.conf'), path.join(ops, 'feedengine-http-entry-20261108.conf'));
  const patch = spawnSync('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--', path.join(__dirname, 'original.conf'), path.join(__dirname, 'feedengine.conf')], { encoding: 'utf8' });
  assert.equal(patch.status, 1);
  let text = patch.stdout;
  text = text.replace(/^diff --git .*$/m, 'diff --git a/feedengine.conf b/feedengine.conf')
    .replace(/^--- .*$/m, '--- a/feedengine.conf').replace(/^\+\+\+ .*$/m, '+++ b/feedengine.conf');
  const patchFile = path.join(__dirname, 'change.patch');
  fs.writeFileSync(patchFile, text);
  const replay = path.join(__dirname, 'replay');
  fs.mkdirSync(replay);
  fs.copyFileSync(path.join(__dirname, 'original.conf'), path.join(replay, 'feedengine.conf'));
  const args = ['-c', 'core.autocrlf=false', 'apply', '--directory=' + path.relative(root, replay).replaceAll('\\', '/')];
  run('git', [...args, patchFile]);
  assert.equal(sha(fs.readFileSync(path.join(replay, 'feedengine.conf'))), sha(fs.readFileSync(path.join(__dirname, 'feedengine.conf'))));
  run('git', [...args, '--reverse', patchFile]);
  assert.equal(sha(fs.readFileSync(path.join(replay, 'feedengine.conf'))), sha(fs.readFileSync(path.join(__dirname, 'original.conf'))));
  v.configHashes = { before: sha(fs.readFileSync(path.join(__dirname, 'original.conf'))), after: sha(fs.readFileSync(path.join(__dirname, 'feedengine.conf'))) };
  save();
  console.log('patch and isolated rollback verified');
} else {
  throw Error('Expected --before, --package or --after');
}
