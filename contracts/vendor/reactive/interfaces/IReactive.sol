// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { IPayer } from "./IPayer.sol";

interface IReactive is IPayer {
    struct LogRecord {
        uint256 chainId;
        address contractAddress;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
        bytes data;
        uint256 blockNumber;
        uint256 opCode;
        uint256 blockHash;
        uint256 txHash;
        uint256 logIndex;
    }

    function react(LogRecord calldata log_) external;
}
