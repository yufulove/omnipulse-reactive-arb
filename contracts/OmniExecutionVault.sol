// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayable } from "./vendor/reactive/interfaces/IPayable.sol";
import { AbstractCallback } from "./vendor/reactive/base/AbstractCallback.sol";

interface IOmniLiquidityVenue {
    function applyReactiveRebalance(
        uint256 referencePriceE8_,
        uint8 actionType_,
        uint256 originSequenceId_
    ) external returns (uint256 postPriceE8);
}

/**
 * @title OmniExecutionVault
 * @notice Authenticated Reactive Omni callback vault deployed on Base Sepolia and Unichain Sepolia.
 *         Measures real on-chain Origin -> Reactive Omni -> Callback loop latency in seconds
 *         using strictly timestamp-based deadlines and cooldowns.
 */
contract OmniExecutionVault is AbstractCallback {
    error UnauthorizedOwner(address caller);
    error StaleCallbackSignal(uint256 latencySeconds, uint256 maxAllowedSeconds);
    error CooldownActive(uint256 currentTimestamp, uint256 nextAllowedTimestamp);

    struct ExecutionReceipt {
        uint256 originChainId;
        uint256 sequenceId;
        uint8 actionType;
        uint256 originPriceE8;
        uint256 postPriceE8;
        uint256 spreadBps;
        uint256 originTimestamp;
        uint256 settledTimestamp;
        uint256 latencySeconds;
    }

    event OmniCallbackSettled(
        address indexed reactiveSender,
        uint256 indexed sequenceId,
        uint8 indexed actionType,
        uint256 originChainId,
        uint256 originPriceE8,
        uint256 localPostPriceE8,
        uint256 spreadBps,
        uint256 originTimestamp,
        uint256 settledTimestamp,
        uint256 latencySeconds
    );

    address public immutable owner;
    IOmniLiquidityVenue public immutable venue;

    uint256 public cooldownSeconds;
    uint256 public maxLatencyWindowSeconds;
    uint256 public lastSettledTimestamp;

    uint256 public totalExecutions;
    uint256 public cumulativeLatencySeconds;
    uint256 public minLatencySeconds;
    uint256 public maxLatencySeconds;
    uint256 public cumulativeSpreadCapturedBps;

    ExecutionReceipt[] private _receipts;

    modifier onlyOwner() {
        if (msg.sender != owner) revert UnauthorizedOwner(msg.sender);
        _;
    }

    constructor(
        IPayable callbackProxy_,
        address callbackSender_,
        address venue_,
        uint256 cooldownSeconds_,
        uint256 maxLatencyWindowSeconds_
    ) payable AbstractCallback(callbackProxy_, callbackSender_) {
        owner = msg.sender;
        venue = IOmniLiquidityVenue(venue_);
        cooldownSeconds = cooldownSeconds_;
        maxLatencyWindowSeconds = maxLatencyWindowSeconds_;
        minLatencySeconds = type(uint256).max;
    }

    function executeOmniOrder(
        address reactiveSender_,
        uint256 originChainId_,
        uint256 sequenceId_,
        uint8 actionType_,
        uint256 originSpotPriceE8_,
        uint256 referencePriceE8_,
        uint256 spreadBps_,
        uint256 originTimestamp_
    ) external onlyServiceProvider onlyCallbackSender(reactiveSender_) {
        uint256 nowTs = block.timestamp;
        if (cooldownSeconds > 0 && lastSettledTimestamp > 0 && nowTs < lastSettledTimestamp + cooldownSeconds) {
            revert CooldownActive(nowTs, lastSettledTimestamp + cooldownSeconds);
        }

        uint256 latencySec = nowTs >= originTimestamp_ ? (nowTs - originTimestamp_) : 0;
        if (maxLatencyWindowSeconds > 0 && latencySec > maxLatencyWindowSeconds) {
            revert StaleCallbackSignal(latencySec, maxLatencyWindowSeconds);
        }

        lastSettledTimestamp = nowTs;
        uint256 postPriceE8 = venue.applyReactiveRebalance(referencePriceE8_, actionType_, sequenceId_);

        totalExecutions += 1;
        cumulativeLatencySeconds += latencySec;
        if (latencySec < minLatencySeconds) minLatencySeconds = latencySec;
        if (latencySec > maxLatencySeconds) maxLatencySeconds = latencySec;
        cumulativeSpreadCapturedBps += spreadBps_;

        _receipts.push(
            ExecutionReceipt({
                originChainId: originChainId_,
                sequenceId: sequenceId_,
                actionType: actionType_,
                originPriceE8: originSpotPriceE8_,
                postPriceE8: postPriceE8,
                spreadBps: spreadBps_,
                originTimestamp: originTimestamp_,
                settledTimestamp: nowTs,
                latencySeconds: latencySec
            })
        );

        emit OmniCallbackSettled(
            reactiveSender_,
            sequenceId_,
            actionType_,
            originChainId_,
            originSpotPriceE8_,
            postPriceE8,
            spreadBps_,
            originTimestamp_,
            nowTs,
            latencySec
        );
    }

    function updateTimingGuards(uint256 cooldownSeconds_, uint256 maxLatencyWindowSeconds_) external onlyOwner {
        cooldownSeconds = cooldownSeconds_;
        maxLatencyWindowSeconds = maxLatencyWindowSeconds_;
    }

    function settleOutstandingDebt() external {
        _coverDebt();
    }

    function getReceiptCount() external view returns (uint256) {
        return _receipts.length;
    }

    function getReceipt(uint256 index_) external view returns (ExecutionReceipt memory) {
        return _receipts[index_];
    }

    function getLatencySummary()
        external
        view
        returns (
            uint256 count,
            uint256 avgLatencyMs,
            uint256 minSec,
            uint256 maxSec,
            uint256 totalSpreadBps
        )
    {
        count = totalExecutions;
        avgLatencyMs = count > 0 ? (cumulativeLatencySeconds * 1000) / count : 0;
        minSec = count > 0 ? minLatencySeconds : 0;
        maxSec = maxLatencySeconds;
        totalSpreadBps = cumulativeSpreadCapturedBps;
    }
}
