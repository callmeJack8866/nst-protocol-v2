#!/bin/bash
set -euo pipefail
node - <<'JS'
const {Contract,JsonRpcProvider}=require('/opt/nst-alerts/current/node_modules/ethers');
const abi=['function getMarginRiskSnapshot(uint256 orderId, bool buyerSide) view returns (tuple(bool buyerSide, uint8 riskStatus, uint256 currentMargin, uint256 initialMargin, uint256 addedMargin, uint256 currentMarginRateBp, uint256 marginCallRateBp, uint256 liquidationRateBp, uint256 marginCallDeadline, uint256 requiredToMarginCallLine, uint256 withdrawableMargin, bool canDynamicFeed, bool canWithdrawMargin, bool canAddMargin, bool needDynamicFeedConfirm, string buttonStatus, uint256 lastFeedTime, string lastFeedStatus, bool isTradingSession, uint256 premiumFeeAmount, uint256 releasedPremiumAmount, uint256 overnightRateBp, uint256 latestFeedFeeAmount, string feeDetailsStatus))'];
const p=new JsonRpcProvider('https://bsc-testnet-rpc.publicnode.com',97,{staticNetwork:true,batchMaxCount:1});
(async()=>{
 const r=new Contract('0x983C506D7b09959D32748d8b15bbF6Aeded5Da6f',abi,p);
 const block=Number(BigInt(await p.send('eth_blockNumber',[])));
 for(const buyer of[true,false]){
  const s=await r.getMarginRiskSnapshot(242,buyer,{blockTag:block});
  console.log(JSON.stringify({orderId:242,block,buyer,riskStatus:Number(s.riskStatus),rateBp:String(s.currentMarginRateBp),deadline:String(s.marginCallDeadline),latestFeedFee:String(s.latestFeedFeeAmount),broadcast:false}));
 }
})().catch(e=>{console.error(e.code||e.message);process.exitCode=1}).finally(()=>p.destroy());
JS
