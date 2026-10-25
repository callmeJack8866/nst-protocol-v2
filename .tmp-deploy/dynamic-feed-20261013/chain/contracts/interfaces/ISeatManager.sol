// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title ISeatManager
 * @notice 席位管理器接口（供 OptionsCore/OptionsSettlement 查询和更新卖方敞口）
 */
interface ISeatManager {
    function isValidSeat(address seller) external view returns (bool);
    function canTakeOrder(address seller, uint256 notional) external view returns (bool);
    function updateExposure(address seller, uint256 notional, bool isAdd) external;
    function receivingWalletOf(address seller) external view returns (address);
}
