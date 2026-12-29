# Spark (SPK) tokenomics — DRAFT

**DRAFT. Polygon Amoy testnet only. Not legal approval. Not financial approval. No cash value.**

This note describes a draft test split for a testnet ERC-20. It is not a launch plan, not an offer, and not permission to sell, transfer for value, or list Spark.

The PrizeSpark website still uses a simulated SPK ledger. That ledger is not connected to the test contract.

## Token

| Field | Draft value |
| --- | --- |
| Name | Spark |
| Symbol | SPK |
| Decimals | 18 |
| Total supply | 10,000,000,000 SPK, minted once at deployment |
| Further minting | None |
| Burning | None |
| Pause | None |
| Owner or admin powers | None |
| Fees | None |
| Upgradability | None |
| Network for this draft | Polygon Amoy testnet only (`chainId` 80002) |

## Draft allocation

The founder asked for a standard industry split for this testnet draft. These figures are not final tokenomics.

| Bucket | Share | Amount (SPK) | Unlock |
| --- | --- | --- | --- |
| Community rewards and ecosystem incentives | 40% | 4,000,000,000 | Unlocked at deployment, held by the community recipient |
| Treasury / reserve | 20% | 2,000,000,000 | Unlocked at deployment, held by the treasury recipient |
| Team and founders | 15% | 1,500,000,000 | 1-year cliff, then linear over the following 3 years (4 years total) |
| Early backers / strategic | 10% | 1,000,000,000 | 6-month cliff, then linear over 18 months (2 years total) |
| Liquidity | 10% | 1,000,000,000 | Unlocked at deployment |
| Advisors | 5% | 500,000,000 | 6-month cliff, then linear over 18 months (2 years total) |

The six buckets add up to exactly 10,000,000,000 SPK.

On this draft, a year is 365 days and six months is 182 days. Vesting uses OpenZeppelin `VestingWalletCliff`. Nothing is releasable before the cliff. At the cliff, the linear schedule catches up, then continues until the end date.

Recipient addresses are chosen at deploy time from environment variables. On testnet they may all default to the deployer address. See `contracts/.env.example`.

## What a real Polygon launch still needs

A real launch on Polygon mainnet is **not** approved. Before any mainnet token, sale, or cash-out, PrizeSpark still needs:

- Legal review, including securities, money transmission, and California DFAL
- A security audit of the contracts
- Final tokenomics approval from the founder

Until then, treat every SPK figure in this repository as simulated or testnet-only.
