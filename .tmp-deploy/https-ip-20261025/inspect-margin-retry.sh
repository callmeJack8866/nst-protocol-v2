#!/bin/bash
set -euo pipefail
cd /opt/nst-alerts/current
runuser -u nstalerts -- node <<'JS'
const{loadConfig}=require('./dist/config'),{db}=require('./dist/store'),{ChainReader}=require('./dist/chain'),{Contract,keccak256}=require('ethers');
(async()=>{const c=loadConfig(),r=new ChainReader(db,c);try{const h=await r.finalizedBlock(),o=await r.core.getOrder(239,{blockTag:h}),risk=await r.risk.getMarginRiskSnapshot(239,false,{blockTag:h});
const settle=new Contract(c.chain.settlement,['function addMargin(uint256,uint256)'],r.stateProvider),minimum=(BigInt(o.notionalUSDT)*BigInt(o.sellerAdditionalMarginRate)+9999n)/10000n;
let preflight;try{await settle.addMargin.staticCall(239,minimum||1n,{from:o.seller,blockTag:h});preflight={ok:true};}catch(e){const data=typeof e.data==='string'?e.data:typeof e.info?.error?.data==='string'?e.info.error.data:'';preflight={ok:false,code:e.code,selector:data.slice(0,10),reason:e.reason||null};}
const slot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',value=await r.stateProvider.getStorage(c.chain.settlement,slot,h),implementation='0x'+value.slice(-40),code=await r.stateProvider.getCode(implementation,h);
console.log(JSON.stringify({block:h,order239:{status:Number(o.status),risk:Number(risk.riskStatus),readerCanAdd:risk.canAddMargin,deadline:Number(o.marginCallDeadline),minimum:minimum.toString(),staticCall:preflight},settlementImplementation:implementation,codeHash:keccak256(code),readOnly:true,transactions:0}));
}finally{r.destroy();await db.$disconnect();}})().catch(e=>{console.error(JSON.stringify({stage:'inspect-margin-retry',code:e.code||'FAILED'}));process.exitCode=1;});
JS
curl --noproxy '*' -sS -o /dev/null -w 'FUNDING_239_HTTP %{http_code}\n' 'https://165.154.40.91/api/nst/order/239/funding?chainId=97'
