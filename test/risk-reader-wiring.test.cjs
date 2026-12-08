const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=process.env.NST_TEST_ROOT||'.';
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const expected='0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f';
test('new independent reader decodes tier as uint8 and reads live configured fee',()=>{
  const code=read('contracts/readers/MarginRiskReader.sol');
  assert.match(code,/struct ReaderFeedRequest/);
  assert.match(code,/uint8 tier;/);
  assert.match(code,/return feedProtocol.getFeedFee\(request.tier\)/);
  assert.ok(!code.includes('return 3 ether'));
});
test('both frontend build environments and address book select the confirmed reader',()=>{
  for(const f of ['frontend/.env','frontend/.env.production'])assert.ok(read(f).includes('VITE_MARGIN_RISK_READER_ADDRESS='+expected));
  assert.equal(JSON.parse(read('deployed-addresses.bscTestnet.uups.json')).MarginRiskReader,expected);
});
test('same getter ABI and pure read-side change: no role grant, fund transfer or order mutation',()=>{
  const code=read('contracts/readers/MarginRiskReader.sol');
  assert.match(code,/function getMarginRiskSnapshot\(uint256 orderId, bool buyerSide\) external view/);
  assert.doesNotMatch(code,/\b(safeTransfer|transferFrom|grantRole|triggerMarginCall|addMargin)\s*\(/);
});
