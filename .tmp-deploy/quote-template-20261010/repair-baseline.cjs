const fs=require('fs'),path=require('path'),crypto=require('crypto'),base=__dirname;
const expected=[
 ['frontend/src/pages/MyOrders.tsx','2d2a2467a10f90a3dfac05edcef0333a24007cc3763e0e1a01c68d8aca9773d0'],
 ['frontend/src/components/QuoteConditionRow.tsx','43ea5146cb5dca0882870aa7d5a63397ea60b5e6d5854e2492d26829a41ee637'],
 ['frontend/src/components/quoteConditions.css','70949e214e44be010ffbf04f947c62b3784b6b2b56ccb0c90c100e57107b1f64'],
 ['frontend/src/components/QuoteOrderHeading.tsx',null],
 ['test/quote-condition-design.test.cjs','c5cfddb9a00034c19916dea31edc6805490243f43723c824e876d90434f5baaa'],
 ['test/quote-collapse.test.cjs','cdea45dd894725365cf42b617bc105d8913cabcdf32d9eceeec71d7840d43afe'],
 ['test/quote-template.test.cjs',null],
 ['design-qa.md','feef40c717b8a8eeddaaf4d70df1ff1fc4ff5a6b86e754d06f57abf086422755']
];
for(const [file,before]of expected)if(before!==null&&crypto.createHash('sha256').update(fs.readFileSync(path.join(base,'original',file))).digest('hex')!==before)throw Error('Original snapshot drift: '+file);
const record=JSON.parse(fs.readFileSync(path.join(base,'baseline.json')));
if(record.manifest)throw Error('Baseline already intact');
fs.writeFileSync(path.join(base,'baseline-probe.json'),JSON.stringify(record,null,2));
fs.writeFileSync(path.join(base,'baseline.json'),JSON.stringify({manifest:expected.map(([file,before])=>({file,before})),website:{entry:'/nst/assets/index-D9Iu1ow6.js',sha256:'a9dfe1a3670c5c2d0ef6ff051ef0582b172b3b3bde282081d11a1112d56ccb0c'},references:['buyer.png','seller.png','current.png']},null,2));
console.log('BASELINE_INDEX_RESTORED_FROM_VERIFIED_ORIGINAL_HASHES originals=6 newFiles=2');
