// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/**
 * @title OmniLiquidityVenue
 * @notice Concentrated-liquidity pool & LP position feed for Base Sepolia (200ms Denim blocks)
 *         and Unichain Sepolia (1s blocks). Strictly uses `block.timestamp` rather than block
 *         counts for TWAP accumulation and cooldowns per Reactive Omni Ground Rules.
 */
contract OmniLiquidityVenue {
    error UnauthorizedCaller(address caller);
    error InvalidPriceParameters();

    uint8 public constant ACTION_CROSS_ROLLUP_ARB = 1;
    uint8 public constant ACTION_STOP_LOSS = 2;
    uint8 public constant ACTION_TAKE_PROFIT = 3;

    event PoolTickUpdated(
        uint256 indexed venueId,
        uint256 indexed sequenceId,
        uint256 spotPriceE8,
        uint256 liquidityUsdE6,
        uint256 originTimestamp
    );

    event VenueRebalanced(
        uint256 indexed venueId,
        uint256 indexed originSequenceId,
        uint8 indexed actionType,
        uint256 prePriceE8,
        uint256 postPriceE8,
        uint8 lpProtectionStatus,
        uint256 settledTimestamp
    );

    address public immutable owner;
    uint256 public immutable venueId;

    address public executionVault;
    uint256 public spotPriceE8;
    uint256 public liquidityUsdE6;
    uint256 public sequenceId;

    // Timestamp-weighted price accumulator (safe across 200ms Base Sepolia & 1s Unichain blocks)
    uint256 public cumulativePriceSecondsE8;
    uint256 public lastTickTimestamp;

    // 0 = ACTIVE_LP, 1 = STOP_LOSS_HEDGED, 2 = TAKE_PROFIT_LOCKED
    uint8 public lpProtectionStatus;
    uint256 public totalRebalances;

    modifier onlyOwner() {
        if (msg.sender != owner) revert UnauthorizedCaller(msg.sender);
        _;
    }

    modifier onlyVaultOrOwner() {
        if (msg.sender != executionVault && msg.sender != owner) {
            revert UnauthorizedCaller(msg.sender);
        }
        _;
    }

    constructor(uint256 venueId_, uint256 initialPriceE8_, uint256 initialLiquidityUsdE6_) {
        if (initialPriceE8_ == 0 || initialLiquidityUsdE6_ == 0) revert InvalidPriceParameters();
        owner = msg.sender;
        venueId = venueId_;
        spotPriceE8 = initialPriceE8_;
        liquidityUsdE6 = initialLiquidityUsdE6_;
        lastTickTimestamp = block.timestamp;
    }

    function setExecutionVault(address vault_) external onlyOwner {
        executionVault = vault_;
    }

    function recordSwapImpulse(
        int256 priceDeltaE8_,
        int256 liquidityDeltaUsdE6_
    ) external returns (uint256 nextSeq, uint256 newPriceE8) {
        _accumulateTwap();

        int256 updatedPrice = int256(spotPriceE8) + priceDeltaE8_;
        if (updatedPrice <= 0) revert InvalidPriceParameters();

        int256 updatedLiq = int256(liquidityUsdE6) + liquidityDeltaUsdE6_;
        if (updatedLiq <= 0) revert InvalidPriceParameters();

        spotPriceE8 = uint256(updatedPrice);
        liquidityUsdE6 = uint256(updatedLiq);
        sequenceId += 1;

        emit PoolTickUpdated(venueId, sequenceId, spotPriceE8, liquidityUsdE6, block.timestamp);
        return (sequenceId, spotPriceE8);
    }

    function setExactPoolState(
        uint256 newSpotPriceE8_,
        uint256 newLiquidityUsdE6_,
        bool resetLpProtection_
    ) external onlyOwner returns (uint256 nextSeq) {
        if (newSpotPriceE8_ == 0 || newLiquidityUsdE6_ == 0) revert InvalidPriceParameters();
        _accumulateTwap();

        if (resetLpProtection_) {
            lpProtectionStatus = 0;
        }
        spotPriceE8 = newSpotPriceE8_;
        liquidityUsdE6 = newLiquidityUsdE6_;
        sequenceId += 1;

        emit PoolTickUpdated(venueId, sequenceId, spotPriceE8, liquidityUsdE6, block.timestamp);
        return sequenceId;
    }

    function applyReactiveRebalance(
        uint256 referencePriceE8_,
        uint8 actionType_,
        uint256 originSequenceId_
    ) external onlyVaultOrOwner returns (uint256 postPriceE8) {
        _accumulateTwap();
        uint256 prePrice = spotPriceE8;

        if (actionType_ == ACTION_CROSS_ROLLUP_ARB && referencePriceE8_ > 0) {
            // Arbitrage execution pulls dislocated local pool 80% toward cross-rollup fair value
            if (prePrice > referencePriceE8_) {
                uint256 gap = prePrice - referencePriceE8_;
                spotPriceE8 = prePrice - ((gap * 80) / 100);
            } else {
                uint256 gap = referencePriceE8_ - prePrice;
                spotPriceE8 = prePrice + ((gap * 80) / 100);
            }
        } else if (actionType_ == ACTION_STOP_LOSS) {
            lpProtectionStatus = 1;
            if (referencePriceE8_ > 0) {
                spotPriceE8 = referencePriceE8_;
            }
        } else if (actionType_ == ACTION_TAKE_PROFIT) {
            lpProtectionStatus = 2;
            if (referencePriceE8_ > 0) {
                spotPriceE8 = referencePriceE8_;
            }
        }

        totalRebalances += 1;
        emit VenueRebalanced(
            venueId,
            originSequenceId_,
            actionType_,
            prePrice,
            spotPriceE8,
            lpProtectionStatus,
            block.timestamp
        );
        return spotPriceE8;
    }

    function _accumulateTwap() internal {
        uint256 elapsed = block.timestamp > lastTickTimestamp ? (block.timestamp - lastTickTimestamp) : 0;
        if (elapsed > 0) {
            cumulativePriceSecondsE8 += spotPriceE8 * elapsed;
            lastTickTimestamp = block.timestamp;
        }
    }
}
