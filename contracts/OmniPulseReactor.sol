// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "./vendor/reactive/interfaces/ISystemContract.sol";
import { IReactive } from "./vendor/reactive/interfaces/IReactive.sol";
import { AbstractReactive } from "./vendor/reactive/base/AbstractReactive.sol";

/**
 * @title OmniPulseReactor
 * @notice Native Reactive Omni (~1s CometBFT instant finality) cross-rollup liquidity & risk reactor.
 *         Watches Base Sepolia (84532, 200ms Denim blocks) and Unichain Sepolia (1301, 1s blocks)
 *         simultaneously and dispatches sub-second callbacks via `SYSTEM.requestCallbackV_1_0`.
 */
contract OmniPulseReactor is AbstractReactive {
    error UnauthorizedOwner(address caller);
    error RoutesAlreadySubscribed();

    uint8 public constant ACTION_CROSS_ROLLUP_ARB = 1;
    uint8 public constant ACTION_STOP_LOSS = 2;
    uint8 public constant ACTION_TAKE_PROFIT = 3;

    // keccak256("PoolTickUpdated(uint256,uint256,uint256,uint256,uint256)")
    uint256 public constant POOL_TICK_TOPIC_0 =
        uint256(keccak256("PoolTickUpdated(uint256,uint256,uint256,uint256,uint256)"));

    struct RollupQuote {
        uint256 spotPriceE8;
        uint256 liquidityUsdE6;
        uint256 originTimestamp;
        uint256 sequenceId;
    }

    struct DispatchParams {
        uint256 originChainId;
        uint256 targetChainId;
        address targetVault;
        uint256 seqId;
        uint8 actionType;
        uint256 originPriceE8;
        uint256 referencePriceE8;
        uint256 spreadBps;
        uint256 originTimestamp;
    }

    event RoutesConfigured(
        uint256 baseChainId,
        address baseVenue,
        address baseVault,
        uint256 unichainChainId,
        address unichainVenue,
        address unichainVault
    );

    event OmniDecisionDispatched(
        uint256 indexed originChainId,
        uint256 indexed targetChainId,
        uint8 indexed actionType,
        uint256 sequenceId,
        uint256 originPriceE8,
        uint256 fairReferencePriceE8,
        uint256 spreadBps,
        uint256 originTimestamp
    );

    address public immutable owner;

    uint256 public baseChainId;
    address public baseVenue;
    address public baseVault;

    uint256 public unichainChainId;
    address public unichainVenue;
    address public unichainVault;

    uint256 public minSpreadBps;
    uint256 public stopLossPriceE8;
    uint256 public takeProfitPriceE8;
    uint256 public maxQuoteSkewSeconds;
    uint64 public callbackGasLimit;
    bool public subscribed;

    RollupQuote public baseQuote;
    RollupQuote public unichainQuote;

    uint256 public totalEventsObserved;
    uint256 public totalCallbacksRequested;

    modifier onlyOwner() {
        if (msg.sender != owner) revert UnauthorizedOwner(msg.sender);
        _;
    }

    constructor(
        uint256 minSpreadBps_,
        uint256 stopLossPriceE8_,
        uint256 takeProfitPriceE8_,
        uint256 maxQuoteSkewSeconds_,
        uint64 callbackGasLimit_
    ) payable {
        owner = msg.sender;
        minSpreadBps = minSpreadBps_;
        stopLossPriceE8 = stopLossPriceE8_;
        takeProfitPriceE8 = takeProfitPriceE8_;
        maxQuoteSkewSeconds = maxQuoteSkewSeconds_;
        callbackGasLimit = callbackGasLimit_ > 0 ? callbackGasLimit_ : 400_000;
    }

    function configureRoutes(
        uint256 baseChainId_,
        address baseVenue_,
        address baseVault_,
        uint256 unichainChainId_,
        address unichainVenue_,
        address unichainVault_
    ) external onlyOwner {
        if (subscribed) revert RoutesAlreadySubscribed();
        baseChainId = baseChainId_;
        baseVenue = baseVenue_;
        baseVault = baseVault_;
        unichainChainId = unichainChainId_;
        unichainVenue = unichainVenue_;
        unichainVault = unichainVault_;
        subscribed = true;

        if (baseChainId_ != 0 && baseVenue_ != address(0)) {
            SYSTEM.subscribe(
                baseChainId_,
                baseVenue_,
                POOL_TICK_TOPIC_0,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE
            );
        }
        if (unichainChainId_ != 0 && unichainVenue_ != address(0)) {
            SYSTEM.subscribe(
                unichainChainId_,
                unichainVenue_,
                POOL_TICK_TOPIC_0,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE,
                REACTIVE_IGNORE
            );
        }

        emit RoutesConfigured(
            baseChainId_,
            baseVenue_,
            baseVault_,
            unichainChainId_,
            unichainVenue_,
            unichainVault_
        );
    }

    function updateRiskThresholds(
        uint256 minSpreadBps_,
        uint256 stopLossPriceE8_,
        uint256 takeProfitPriceE8_,
        uint256 maxQuoteSkewSeconds_,
        uint64 callbackGasLimit_
    ) external onlyOwner {
        minSpreadBps = minSpreadBps_;
        stopLossPriceE8 = stopLossPriceE8_;
        takeProfitPriceE8 = takeProfitPriceE8_;
        maxQuoteSkewSeconds = maxQuoteSkewSeconds_;
        if (callbackGasLimit_ > 0) {
            callbackGasLimit = callbackGasLimit_;
        }
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external override onlySystem {
        totalEventsObserved += 1;

        uint256 seqId = log_.topic2;
        (uint256 spotPriceE8, uint256 liquidityUsdE6, uint256 originTimestamp) = abi.decode(
            log_.data,
            (uint256, uint256, uint256)
        );

        address originVault = address(0);
        uint256 peerChainId = 0;
        address peerVault = address(0);

        if (log_.chainId == baseChainId && log_.contractAddress == baseVenue) {
            baseQuote = RollupQuote(spotPriceE8, liquidityUsdE6, originTimestamp, seqId);
            originVault = baseVault;
            peerChainId = unichainChainId;
            peerVault = unichainVault;
        } else if (log_.chainId == unichainChainId && log_.contractAddress == unichainVenue) {
            unichainQuote = RollupQuote(spotPriceE8, liquidityUsdE6, originTimestamp, seqId);
            originVault = unichainVault;
            peerChainId = baseChainId;
            peerVault = baseVault;
        } else {
            return;
        }

        // Priority 1: Immediate LP Stop-Loss or Take-Profit band protection on the affected rollup
        if (stopLossPriceE8 > 0 && spotPriceE8 <= stopLossPriceE8 && originVault != address(0)) {
            uint256 lossBps = ((stopLossPriceE8 - spotPriceE8) * 10_000) / stopLossPriceE8;
            _dispatchCallback(
                DispatchParams(
                    log_.chainId,
                    log_.chainId,
                    originVault,
                    seqId,
                    ACTION_STOP_LOSS,
                    spotPriceE8,
                    stopLossPriceE8,
                    lossBps,
                    originTimestamp
                )
            );
            return;
        }
        if (takeProfitPriceE8 > 0 && spotPriceE8 >= takeProfitPriceE8 && originVault != address(0)) {
            uint256 gainBps = ((spotPriceE8 - takeProfitPriceE8) * 10_000) / takeProfitPriceE8;
            _dispatchCallback(
                DispatchParams(
                    log_.chainId,
                    log_.chainId,
                    originVault,
                    seqId,
                    ACTION_TAKE_PROFIT,
                    spotPriceE8,
                    takeProfitPriceE8,
                    gainBps,
                    originTimestamp
                )
            );
            return;
        }

        // Priority 2: Cross-rollup liquidity-weighted spread arbitrage between Base Sepolia & Unichain Sepolia
        _evaluateCrossRollupArbitrage(log_.chainId, seqId, spotPriceE8, originTimestamp, originVault, peerChainId, peerVault);
    }

    function _evaluateCrossRollupArbitrage(
        uint256 originChainId_,
        uint256 seqId_,
        uint256 spotPriceE8_,
        uint256 originTimestamp_,
        address originVault_,
        uint256 peerChainId_,
        address peerVault_
    ) internal {
        if (baseQuote.spotPriceE8 == 0 || unichainQuote.spotPriceE8 == 0) return;

        uint256 timeSkew = baseQuote.originTimestamp >= unichainQuote.originTimestamp
            ? (baseQuote.originTimestamp - unichainQuote.originTimestamp)
            : (unichainQuote.originTimestamp - baseQuote.originTimestamp);
        if (maxQuoteSkewSeconds > 0 && timeSkew > maxQuoteSkewSeconds) return;

        uint256 highPrice = baseQuote.spotPriceE8 >= unichainQuote.spotPriceE8
            ? baseQuote.spotPriceE8
            : unichainQuote.spotPriceE8;
        uint256 lowPrice = baseQuote.spotPriceE8 < unichainQuote.spotPriceE8
            ? baseQuote.spotPriceE8
            : unichainQuote.spotPriceE8;
        uint256 spreadBps = ((highPrice - lowPrice) * 10_000) / lowPrice;
        if (spreadBps < minSpreadBps) return;

        uint256 totalLiq = baseQuote.liquidityUsdE6 + unichainQuote.liquidityUsdE6;
        uint256 fairPriceE8 = totalLiq > 0
            ? (baseQuote.spotPriceE8 * baseQuote.liquidityUsdE6 +
                unichainQuote.spotPriceE8 * unichainQuote.liquidityUsdE6) / totalLiq
            : (highPrice + lowPrice) / 2;

        if (originVault_ != address(0)) {
            _dispatchCallback(
                DispatchParams(
                    originChainId_,
                    originChainId_,
                    originVault_,
                    seqId_,
                    ACTION_CROSS_ROLLUP_ARB,
                    spotPriceE8_,
                    fairPriceE8,
                    spreadBps,
                    originTimestamp_
                )
            );
        }
        if (peerVault_ != address(0) && peerChainId_ != 0) {
            uint256 peerPrice = peerChainId_ == baseChainId
                ? baseQuote.spotPriceE8
                : unichainQuote.spotPriceE8;
            _dispatchCallback(
                DispatchParams(
                    originChainId_,
                    peerChainId_,
                    peerVault_,
                    seqId_,
                    ACTION_CROSS_ROLLUP_ARB,
                    peerPrice,
                    fairPriceE8,
                    spreadBps,
                    originTimestamp_
                )
            );
        }
    }

    function settleOutstandingDebt() external {
        _coverDebt();
    }

    function _dispatchCallback(DispatchParams memory p_) internal {
        // Reserve first 160-bit slot as `address(0)` — Reactive Callback Proxy injects `address(this)` automatically
        bytes memory payload = abi.encodeWithSignature(
            "executeOmniOrder(address,uint256,uint256,uint8,uint256,uint256,uint256,uint256)",
            address(0),
            p_.originChainId,
            p_.seqId,
            p_.actionType,
            p_.originPriceE8,
            p_.referencePriceE8,
            p_.spreadBps,
            p_.originTimestamp
        );

        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: p_.targetChainId,
                recipient: p_.targetVault,
                gasLimit: callbackGasLimit,
                payload: payload
            })
        );
        totalCallbacksRequested += 1;

        emit OmniDecisionDispatched(
            p_.originChainId,
            p_.targetChainId,
            p_.actionType,
            p_.seqId,
            p_.originPriceE8,
            p_.referencePriceE8,
            p_.spreadBps,
            p_.originTimestamp
        );
    }
}
