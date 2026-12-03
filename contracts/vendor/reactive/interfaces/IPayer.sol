// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

interface IPayer {
    function pay(uint256 amount_) external;
    receive() external payable;
}
