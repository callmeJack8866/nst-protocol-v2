import {Contract,formatUnits} from 'ethers';
export async function readNstDynamicTier(provider:any, address:string, requestId:number|string|bigint) {
 if(!provider||!address)throw Error('NST dynamic tier provider/config missing');
 const contract=new Contract(address,[
  'function feedRequests(uint256) view returns(uint256 requestId,uint256 orderId,uint8 feedType,uint8 tier,uint256 deadline,uint256 createdAt,uint8 totalFeeders,uint8 submittedCount,uint256 finalPrice,bool finalized,address requester)',
  'function tierConfigs(uint8) view returns(uint8 totalFeeders,uint8 effectiveFeeds,uint256 platformFee,uint256 feederReward,uint256 totalFee)',
  'function usdt() view returns(address)',
 ],provider);
 const request=await contract.feedRequests(requestId);
 if(Number(request.feedType)!==1||Number(request.orderId)<=0)throw Error('Not an NST dynamic request');
 const config=await contract.tierConfigs(request.tier),total=Number(config.totalFeeders),effective=Number(config.effectiveFeeds);
 if(total<1||effective<1||effective>total||Number(request.totalFeeders)!==total)throw Error('NST dynamic tier mismatch');
 if(Number(request.tier)===3&&(Number((await provider.getNetwork()).chainId)!==97||total!==1||effective!==1))throw Error('NST 1/1 tier is BSC Testnet only');
 const token=new Contract(await contract.usdt(),['function decimals() view returns(uint8)'],provider),decimals=Number(await token.decimals());
 return {requiredFeeders:total,consensusThreshold:`${effective}/${total}`,feeAmount:Number(formatUnits(config.totalFee,decimals)),rewardAmount:Number(formatUnits(config.feederReward,decimals))};
}
