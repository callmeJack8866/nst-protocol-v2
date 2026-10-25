const fs = require('fs');
const { Interface } = require('ethers');
const base = '.tmp-deploy/dynamic-risk-20261003';
const old = fs.readFileSync(`${base}/original/abis.stage.ts`, 'utf8').match(/'(function getMarginRiskSnapshot[^']+)'/)[1];
const raw = JSON.parse(fs.readFileSync(`${base}/raw-risk.json`, 'utf8'));
let code = '';
try { new Interface([old]).decodeFunctionResult('getMarginRiskSnapshot', raw.seller); }
catch (error) { code = error.code; }
if (code !== 'BAD_DATA') throw Error('Expected real baseline decode failure');
console.log('BASELINE_CONFIRMED: old flattened ABI fails to decode captured on-chain #216 tuple; error=BAD_DATA; broadcast=false');
