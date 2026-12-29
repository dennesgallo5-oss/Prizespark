// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Spark (SPK)
/// @notice Draft ERC-20 for Polygon Amoy testnet only. Fixed supply, minted once
///         at deployment. No further minting, burning, pause, owner, fees, or
///         upgrade path. This is not a live coin and has no cash value.
contract Spark is ERC20 {
    uint256 public constant TOTAL_SUPPLY = 10_000_000_000 * 10 ** 18;

    constructor() ERC20("Spark", "SPK") {
        _mint(msg.sender, TOTAL_SUPPLY);
    }
}
