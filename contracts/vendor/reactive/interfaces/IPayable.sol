// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

interface IPayable {
    receive() external payable;
    function debt(address contract_) external view returns (uint256 debt_);
}
