export type PositionSide = 'buyer' | 'seller';

export type PositionPnlInput = {
  side: PositionSide;
  notionalAmount: number;
  strikePrice: number;
  marketPrice: number;
  direction: number;
  premiumAmount: number;
  platformFees?: number;
};

export function calculatePositionPnl({
  side,
  notionalAmount,
  strikePrice,
  marketPrice,
  direction,
  premiumAmount,
  platformFees = 0,
}: PositionPnlInput) {
  if (notionalAmount <= 0 || strikePrice <= 0 || marketPrice <= 0) {
    return { floating: 0, net: 0, positive: true };
  }

  const buyerFloating = direction === 0
    ? ((marketPrice - strikePrice) / strikePrice) * notionalAmount
    : ((strikePrice - marketPrice) / strikePrice) * notionalAmount;
  const floating = side === 'buyer' ? buyerFloating : -buyerFloating;
  const premiumPnl = side === 'buyer' ? -premiumAmount : premiumAmount;
  const net = floating + premiumPnl - Math.max(0, platformFees);

  return { floating, net, positive: net >= 0 };
}
