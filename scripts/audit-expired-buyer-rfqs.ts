import { ethers } from "hardhat";
import addresses from "../deployed-addresses.bscTestnet.uups.json";

async function main() {
  const optionsCore = await ethers.getContractAt("OptionsCore", addresses.OptionsCore);
  const config = await ethers.getContractAt("Config", addresses.Config);
  const rfqValidityPeriod = Number(await config.rfqValidityPeriod());
  const nextOrderId = Number(await optionsCore.nextOrderId());
  const now = Math.floor(Date.now() / 1000);
  const expiredOpenOrders = [];
  const malformedOpenOrders = [];

  for (let orderId = 1; orderId < nextOrderId; orderId++) {
    try {
      const order = await optionsCore.getOrder(orderId);
      const status = Number(order.status);
      const expiryTimestamp = Number(order.expiryTimestamp);
      const createdAt = Number(order.createdAt);
      const rfqExpiresAt = createdAt > 0 ? createdAt + rfqValidityPeriod : 0;
      const listingExpiresAt = rfqExpiresAt > 0 && expiryTimestamp > 0
        ? Math.min(rfqExpiresAt, expiryTimestamp)
        : rfqExpiresAt || expiryTimestamp;
      const isBuyerRfq = String(order.buyer).toLowerCase() !== ethers.ZeroAddress;

      if (isBuyerRfq && (status === 0 || status === 1) && now >= listingExpiresAt) {
        expiredOpenOrders.push({
          orderId,
          status,
          expiry: new Date(expiryTimestamp * 1000).toISOString(),
          listingExpiredAt: new Date(listingExpiresAt * 1000).toISOString(),
        });
      }

      const sellerMarginCallDeadline = Number(order.sellerMarginCallDeadline);
      const sellerAdditionalMarginRate = Number(order.sellerAdditionalMarginRate);
      if (
        isBuyerRfq
        && (status === 0 || status === 1)
        && (sellerMarginCallDeadline > 24 * 60 * 60 || sellerAdditionalMarginRate > 10000)
      ) {
        malformedOpenOrders.push({
          orderId,
          asset: `${order.underlyingName}/${order.underlyingCode}`,
          status,
          expiry: new Date(expiryTimestamp * 1000).toISOString(),
          sellerMarginCallDeadline,
          sellerAdditionalMarginRate,
          sellerMaintenanceMarginRate: Number(order.sellerMaintenanceMarginRate),
          sellerLiquidationMarginRate: Number(order.sellerLiquidationMarginRate),
          createdAt: Number(order.createdAt),
        });
      }
    } catch {
      // Ignore gaps or unreadable historical entries.
    }
  }

  console.log(JSON.stringify({
    checkedAt: new Date(now * 1000).toISOString(),
    nextOrderId,
    expiredOpenBuyerRfqCount: expiredOpenOrders.length,
    expiredOpenOrders,
    malformedOpenBuyerRfqCount: malformedOpenOrders.length,
    malformedOpenOrders,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
