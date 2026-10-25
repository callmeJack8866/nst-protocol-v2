// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./NSTTypes.sol";
import "../storage/OrderBook.sol";
import "../vault/VaultManager.sol";
import "../interfaces/ISeatManager.sol";

/// @dev Linked, immutable implementation code. DELEGATECALL preserves the
/// QuoteModule caller/roles; this library adds no storage and accepts no user call.
library InitialTradeCancellation {
    // Same member order/types as the original QuoteModule.QuoteMeta storage.
    struct QuoteMeta {
        uint256 changedFieldsCount;
        uint256 cancelledAt;
        uint256 buyerProcessedAt;
        bool archivedBySeller;
        uint256 archivedAt;
        uint256 version;
        uint256 changedFieldsMask;
    }

    function finalizeQuotes(uint256 orderId, bool cancelAccepted, OrderBook book,
        VaultManager vault, address token, mapping(uint256 => QuoteMeta) storage meta) public {
        Quote[] memory quotes = book.getQuotes(orderId);
        for (uint256 i = 0; i < quotes.length; i++) {
            bool refund = quotes[i].status == QuoteStatus.Active;
            if (!refund && !(cancelAccepted && quotes[i].status == QuoteStatus.Accepted)) continue;
            quotes[i].status = QuoteStatus.Rejected;
            meta[quotes[i].quoteId].buyerProcessedAt = block.timestamp;
            meta[quotes[i].quoteId].version++;
            book.setQuote(quotes[i].quoteId, quotes[i]);
            if (refund && quotes[i].marginAmount > 0) vault.withdrawMargin(quotes[i].seller, token, quotes[i].marginAmount);
        }
    }

    function cancel(
        uint256 orderId, uint256 sellerRefundAmount, OrderBook book, VaultManager vault, address token, ISeatManager seat
    ) public returns (uint256 buyerRefund, uint256 sellerRefund) {
        Order memory order = book.getOrder(orderId);
        buyerRefund = order.premiumEscrowAmount + order.buyerPremiumReserve + order.buyerCurrentMargin;
        // Explicit seller refusal may already have deducted its fee in the caller.
        sellerRefund = sellerRefundAmount;
        order.premiumEscrowAmount = 0;
        order.buyerPremiumReserve = 0;
        order.buyerCurrentMargin = 0;
        order.currentMargin = 0;
        order.status = OrderStatus.CANCELLED;
        order.settledAt = block.timestamp;
        book.setOrder(order.orderId, order);
        if (buyerRefund > 0) vault.withdrawMargin(order.buyer, token, buyerRefund);
        if (sellerRefund > 0) vault.withdrawMargin(order.seller, token, sellerRefund);
        if (order.sellerType == SellerType.SeatSeller) seat.updateExposure(order.seller, order.notionalUSDT, false);
    }
}
