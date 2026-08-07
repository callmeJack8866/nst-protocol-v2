// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./VaultManager.sol";

/**
 * @title VaultManagerV2
 * @notice Adds conversion of an existing user lock into a protocol fee.
 */
contract VaultManagerV2 is VaultManager {
    function collectLockedFee(
        address user,
        address token,
        uint256 amount,
        string calldata feeType
    ) external onlyOperator nonReentrant whenNotPaused {
        if (amount == 0) revert AmountMustBeGreaterThanZero();
        if (userMarginBalance[user][token] < amount) revert InsufficientUserBalance();

        userMarginBalance[user][token] -= amount;
        marginPoolBalance[token] -= amount;
        profitPoolBalance[token] += amount;

        address pointsAddr = config.pointsManagerAddress();
        if (pointsAddr != address(0)) {
            try IPointsManager(pointsAddr).recordPoints(user, amount, feeType) {
            } catch {
            }
        }

        emit FeeCollected(token, amount, feeType, block.timestamp);
    }
}
