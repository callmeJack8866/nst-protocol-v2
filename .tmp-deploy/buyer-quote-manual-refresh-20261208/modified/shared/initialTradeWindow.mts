type WindowOrder=Record<string,unknown>;
export function getInitialTradeWindow(order:WindowOrder,now:number,legacyFeedSeconds:number|null=null){
  const status=Number(order.status),pending=status===2||status===3;
  const price=Number(order.strikePrice||order.lastFeedPrice||0);
  const stage=pending?(status===2&&price>0?'confirmation':'feed'):null;
  const feed=Number(order.initialFeedExpiresAt||0),confirmation=Number(order.sellerConfirmationExpiresAt||0);
  const verified=order.initialWindowsRead!==false&&['initialFeedExpiresAt','sellerConfirmationExpiresAt'].every(k=>Object.prototype.hasOwnProperty.call(order,k)&&order[k]!==undefined&&order[k]!==null&&Number.isSafeInteger(Number(order[k]))&&Number(order[k])>=0);
  const legacy=verified&&feed===0&&confirmation===0;
  const raw=stage==='confirmation'?confirmation:feed;
  const fallback=legacy&&stage==='feed'&&Number(order.matchedAt)>0&&legacyFeedSeconds&&legacyFeedSeconds>0?Number(order.matchedAt)+legacyFeedSeconds:0;
  const deadline=Number.isSafeInteger(raw)&&raw>0?raw:fallback||null;
  const expired=!!stage&&deadline!==null&&(raw>0?now>=deadline:now>deadline);
  const kind=!stage?'inactive':!Number.isFinite(now)||now<0?'loading':deadline!==null?expired?'expired':'active':legacy?'legacy':'loading';
  return {stage,kind,deadline,canDecide:stage==='confirmation'&&(kind==='active'||kind==='legacy')};
}
export function assertInitialTradeDecision(order:WindowOrder,chainTimestamp:number){
  const window=getInitialTradeWindow(order,chainTimestamp);
  if(window.kind==='expired')throw Object.assign(Error('卖方确认期限已到，等待链上取消与退款；请刷新订单，不再提交成交或拒绝交易。'),{code:'INITIAL_CONFIRMATION_EXPIRED'});
  if(Number(order.strikePrice||0)<=0||Number(order.lastFeedPrice||0)<=0)throw Object.assign(Error('初始价格尚未核验完成，请刷新订单。'),{code:'INITIAL_TRADE_NOT_READY'});
  if(!window.canDecide)throw Object.assign(Error(window.kind==='loading'?'确认期限尚未核验，请重新读取订单后再操作。':'订单已变更状态或初始价格尚未就绪，请刷新订单。'),{code:window.kind==='loading'?'INITIAL_WINDOW_UNVERIFIED':'INITIAL_TRADE_NOT_READY'});
}
