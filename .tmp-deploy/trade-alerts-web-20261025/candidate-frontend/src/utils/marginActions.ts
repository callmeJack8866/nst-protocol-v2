import { ORDER_STATUS } from '../constants/orderStatus.ts';

export function hasMarginAccount(contractStructure: number, side: 'buyer' | 'seller') {
  return side === 'seller' || contractStructure !== 0;
}

export function canAddPositionMargin(status: number, contractStructure: number, side: 'buyer' | 'seller', riskStatus: string) {
  return status === ORDER_STATUS.LIVE
    && hasMarginAccount(contractStructure, side)
    && ['normal', 'margin_call', 'pending_feed_confirm'].includes(riskStatus);
}

export function minimumAdditionalMargin(notional: bigint, rateBp: bigint) {
  return (notional * rateBp + 9999n) / 10000n;
}
