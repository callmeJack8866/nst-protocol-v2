// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "../interfaces/IOptionsCore.sol";
import "../libraries/NSTTypes.sol";

contract SettlementConfirmation {
    struct Confirmation {
        bool buyerConfirmed;
        bool sellerConfirmed;
        uint256 buyerConfirmedAt;
        uint256 sellerConfirmedAt;
    }

    IOptionsCore public immutable optionsCore;
    mapping(uint256 => Confirmation) private confirmations;

    error NotSettlementParty();
    error OrderNotPendingSettlement();

    event SettlementConfirmed(
        uint256 indexed orderId,
        address indexed party,
        bool buyerConfirmed,
        bool sellerConfirmed,
        uint256 timestamp
    );

    constructor(address _optionsCore) {
        optionsCore = IOptionsCore(_optionsCore);
    }

    function confirmSettlement(uint256 orderId) external {
        Order memory order = optionsCore.getOrder(orderId);
        if (order.status != OrderStatus.PENDING_SETTLEMENT) revert OrderNotPendingSettlement();

        Confirmation storage confirmation = confirmations[orderId];
        if (msg.sender == order.buyer) {
            if (!confirmation.buyerConfirmed) {
                confirmation.buyerConfirmed = true;
                confirmation.buyerConfirmedAt = block.timestamp;
            }
        } else if (msg.sender == order.seller) {
            if (!confirmation.sellerConfirmed) {
                confirmation.sellerConfirmed = true;
                confirmation.sellerConfirmedAt = block.timestamp;
            }
        } else {
            revert NotSettlementParty();
        }

        emit SettlementConfirmed(
            orderId,
            msg.sender,
            confirmation.buyerConfirmed,
            confirmation.sellerConfirmed,
            block.timestamp
        );
    }

    function getConfirmation(uint256 orderId)
        external
        view
        returns (
            bool buyerConfirmed,
            bool sellerConfirmed,
            uint256 buyerConfirmedAt,
            uint256 sellerConfirmedAt,
            bool bothConfirmed
        )
    {
        Confirmation memory confirmation = confirmations[orderId];
        buyerConfirmed = confirmation.buyerConfirmed;
        sellerConfirmed = confirmation.sellerConfirmed;
        buyerConfirmedAt = confirmation.buyerConfirmedAt;
        sellerConfirmedAt = confirmation.sellerConfirmedAt;
        bothConfirmed = confirmation.buyerConfirmed && confirmation.sellerConfirmed;
    }

    function canSettle(uint256 orderId) external view returns (bool) {
        Confirmation memory confirmation = confirmations[orderId];
        if (confirmation.buyerConfirmed && confirmation.sellerConfirmed) {
            return true;
        }

        Order memory order = optionsCore.getOrder(orderId);
        uint256 startTime = order.settledAt > 0 ? order.settledAt : order.matchedAt;
        return startTime > 0 && block.timestamp > startTime + order.arbitrationWindow;
    }

    function hasConfirmed(uint256 orderId, address party) external view returns (bool) {
        Order memory order = optionsCore.getOrder(orderId);
        Confirmation memory confirmation = confirmations[orderId];
        if (party == order.buyer) return confirmation.buyerConfirmed;
        if (party == order.seller) return confirmation.sellerConfirmed;
        return false;
    }
}
