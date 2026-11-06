import type {OrderFundingLedger} from '../services/orderFunding';
type PriceRecord={source:string;requestId:number;feedType:number;createdAt:number;finalPrice:any;finalized:boolean;failureReason?:string;txHash?:string;[key:string]:any};
const raw=(value:any)=>{try{return BigInt(value?.toString()||0);}catch{return 0n;}};
// Only verified returned-price events identify the initial price actually used by this trade.
// matchedAt is the seller-confirmation time in LIVE; do not require returnedAt >= matchedAt.
export function mergeTradeInitialFeed<T extends PriceRecord>(order:any, records:T[], ledger?:OrderFundingLedger):T[] {
 const orderId=Number(order.orderId||0),strike=raw(order.strikePrice),matchedAt=Number(order.matchedAt||0);
 if(!ledger||ledger.orderId!==orderId||strike<=0n||matchedAt<=0)return records;
 const acceptance=ledger.events.filter(event=>event.source==='core'&&event.name==='InitialFeedRequired'&&Number(event.args.orderId)===orderId&&Number(event.args.timestamp)<=matchedAt)
  .sort((a,b)=>b.blockNumber-a.blockNumber||b.index-a.index)[0];
 const acceptedAt=Number(acceptance?.args.timestamp||order.createdAt||0);
 const proof=ledger.events.filter(event=>event.source==='core'&&event.name==='InitialFeedPriceReady'&&Number(event.args.orderId)===orderId
  &&raw(event.args.anchorPrice??event.args.price)===strike&&Number(event.args.timestamp)>=acceptedAt&&Number(event.args.timestamp)>0&&Number(event.args.timestamp)<=matchedAt)
  .sort((a,b)=>b.blockNumber-a.blockNumber||b.index-a.index)[0];
 if(!proof)return records;
 const returnedAt=Number(proof.args.timestamp);
 const existing=records.filter(record=>record.feedType===0&&record.finalized&&!record.failureReason&&raw(record.finalPrice)===strike&&record.createdAt>=acceptedAt&&record.createdAt<=returnedAt)
  .sort((a,b)=>b.createdAt-a.createdAt)[0];
 if(existing)return records.map(record=>record===existing?{...record,isTradeInitial:true,finalizedAt:returnedAt,txHash:proof.transactionHash}:record);
 return [...records,{source:'core',requestId:-(proof.blockNumber*100000+proof.index+1),feedType:0,tier:0,deadline:0,createdAt:returnedAt,finalizedAt:returnedAt,totalFeeders:0,submittedCount:0,
  finalPrice:proof.args.anchorPrice??proof.args.price,finalized:true,isTradeInitial:true,txHash:proof.transactionHash} as unknown as T];
}
