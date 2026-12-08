export type FundingRecord = {
  category: 'fee' | 'feed' | 'margin' | 'premium_release' | 'premium_refund' | 'premium_receipt' | 'penalty' | 'cash';
  label: string;
  amount: number;
  payer: string;
  receiver: string;
  beneficiary?: string;
  txHash: string;
  logIndex?: number;
};

const sameAddress = (a: string, b: string) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const positiveAmount = (n: number | undefined) => Number.isFinite(n) && Number(n) >= 0 ? Number(n) : 0;

// Values are in settlement-token units. Only confirmed, order-associated records
// belong here. No nominal-rate estimate may silently stand in for a paid fee.
export function calculateHoldingFeeBreakdown({ side, wallet, premium, escrow, released,
  accountingAvailable, records = [], recordsComplete = false, closed = false, vault = '', terminal = false,
}: {
  side: 'buyer' | 'seller'; wallet: string; premium: number;
  escrow?: number; released?: number; accountingAvailable: boolean;
  records?: FundingRecord[]; recordsComplete?: boolean; closed?: boolean; vault?: string; terminal?: boolean;
}) {
  const nominal = positiveAmount(premium);
  const locked = positiveAmount(escrow);
  const paid = positiveAmount(released);
  const seen = new Set<string>();
  const confirmed = records.filter(record => {
    if (!/^0x[0-9a-f]{64}$/i.test(record.txHash) || !Number.isFinite(record.amount) || record.amount < 0) return false;
    const key = record.logIndex !== undefined ? `${record.txHash.toLowerCase()}:${record.logIndex}:${record.category}`
      : `${record.txHash.toLowerCase()}:${record.category}:${record.label}:${record.amount}:${record.payer.toLowerCase()}:${record.receiver.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const sum = (category: FundingRecord['category'], incoming: boolean) => confirmed
    .filter(record => record.category === category && sameAddress(incoming ? record.receiver : record.payer, wallet))
    .reduce((total, record) => total + record.amount, 0);
  const received = sum('premium_receipt', true);
  const designatedReceipts = confirmed.filter(record => record.category === 'premium_receipt'
    && sameAddress(record.beneficiary || '', wallet) && !sameAddress(record.receiver, wallet));
  const designatedReceived = designatedReceipts.reduce((n, record) => n + record.amount, 0);
  const refunded = sum('premium_refund', true);
  const returnedToBuyer = confirmed.filter(record => record.category === 'premium_refund').reduce((n, record) => n + record.amount, 0);
  const accountingValid = accountingAvailable && escrow !== undefined && released !== undefined
    && Number.isFinite(escrow) && Number.isFinite(released) && Number(escrow) >= 0 && Number(released) >= 0
    && locked + paid <= nominal + 1e-9 && received + designatedReceived <= paid + 1e-9;
  let premiumStatus = '待核验';
  if (accountingAvailable && !accountingValid) premiumStatus = '账目待核验';
  if (accountingValid) {
    if (side === 'buyer') {
      premiumStatus = paid > 0 && locked > 0 ? '部分支付，部分锁定' : paid > 0 ? '已支付' : locked > 0 ? '已锁定' : refunded > 0 ? '已退回' : nominal === 0 ? '无期权费' : '待核验';
    } else {
      premiumStatus = designatedReceived >= paid && paid > 0 && locked === 0 ? '已支付至指定收款钱包'
        : received >= paid && paid > 0 && locked === 0 ? '已收取'
        : paid > 0 && locked > 0 ? '部分释放，到账待核验'
        : paid > 0 ? '已释放，到账待核验' : locked > 0 ? '待收取' : returnedToBuyer > 0 ? '已退回买方' : nominal === 0 ? '无期权费' : '待核验';
    }
  }
  // Receivable premium is income for the seller, never an expense. After a
  // pro-rata release, refunded/removed escrow is not counted a second time.
  const recognizedPremium = accountingValid ? locked + paid : 0;
  const premiumEffect = recognizedPremium === 0 ? 0 : side === 'seller' ? recognizedPremium : -recognizedPremium;
  const feeExpense = sum('fee', false);
  const feeIncome = sum('fee', true);
  const penaltyExpense = sum('penalty', false);
  const fees = confirmed.filter(record => record.category === 'fee'
    && (sameAddress(record.payer, wallet) || sameAddress(record.receiver, wallet)));
  const feedRecords = confirmed.filter(record => record.category === 'feed' && sameAddress(record.payer, wallet));
  const cashRows = confirmed.filter(record => record.category === 'cash');
  const settledNet = closed && recordsComplete && vault && cashRows.length > 0 ? cashRows.reduce((net, record) =>
    net + (sameAddress(record.payer, vault) && (sameAddress(record.receiver, wallet) || sameAddress(record.beneficiary || '', wallet)) ? record.amount : 0)
    - (sameAddress(record.receiver, vault) && sameAddress(record.payer, wallet) ? record.amount : 0), 0) : undefined;
  return {
    premium: nominal, premiumStatus, premiumLocked: locked, premiumReleased: paid,
    premiumWalletReceived: received, premiumRefunded: refunded, premiumEffect,
    designatedReceived, designatedReceipts,
    feeExpense, feeIncome, fees, penaltyExpense, settledNet, feedExpense: sum('feed', false), feedRecords,
    incoming: (side === 'seller' ? recognizedPremium : 0) + feeIncome,
    outgoing: (side === 'buyer' ? recognizedPremium : 0) + feeExpense + penaltyExpense,
    verified: accountingValid && (recognizedPremium > 0 || nominal === 0 || returnedToBuyer > 0 || closed)
      && recordsComplete && (!terminal || settledNet !== undefined),
    recordsComplete,
  };
}

export function calculateHoldingNetPnl(floating: number, funds: ReturnType<typeof calculateHoldingFeeBreakdown>) {
  return funds.settledNet ?? floating + funds.premiumEffect + funds.feeIncome - funds.feeExpense - funds.penaltyExpense;
}
