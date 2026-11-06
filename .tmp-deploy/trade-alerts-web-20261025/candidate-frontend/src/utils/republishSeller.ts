/** Preserve access scope, but require explicit selection of the new counterparty. */
export function getRepublishSellerSelection(source: { sellerType?: unknown; designatedSeller?: string }) {
  const type = Number(source.sellerType || 0);
  return {
    sellerType: type === 2 ? 'designated' as const : type === 1 ? 'seat' as const : 'openSeat' as const,
    designatedSeller: '',
    notice: type === 2
      ? `历史订单指定卖方为 ${source.designatedSeller || '未记录'}。新询价尚未选择指定卖方，请填写本次报价钱包的完整地址；其他钱包不会看到该询价。`
      : '当前订单开始日期已更新为最新时间。',
  };
}
