const fs = require('fs'), path = require('path'), cp = require('child_process');
const entry = path.resolve(process.argv[2]);
const output = path.join(__dirname, process.argv[3] || 'transaction-tests.cjs');
const esbuild = require('../../frontend/node_modules/esbuild');
esbuild.buildSync({ entryPoints: [entry], outfile: output, bundle: true, platform: 'node', format: 'cjs', external: ['ethers'] });
const result = cp.spawnSync(process.execPath, ['--test', output], { encoding: 'utf8' });
process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || ''); process.exitCode = result.status ?? 1;
