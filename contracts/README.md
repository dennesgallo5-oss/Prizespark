# Spark (SPK) contracts — Amoy testnet draft

This folder is separate from the PrizeSpark website. The website still uses the simulated `spk_ledger_entries` ledger. That ledger is **not** connected to these contracts.

**DRAFT / testnet only. Not legal or financial approval. No cash value.**

Do not deploy to Polygon mainnet. The deploy script refuses every chain except Polygon Amoy (`chainId` 80002).

## What is in here

- `Spark` — OpenZeppelin ERC-20 named Spark, symbol SPK, 18 decimals, fixed supply of 10,000,000,000 minted once at deployment
- `SparkCliffVesting` — OpenZeppelin `VestingWalletCliff` for the team, early-backer, and advisor buckets
- A deploy script that splits the supply and refuses any network other than Amoy

See `docs/TOKENOMICS.md` in the repository root for the draft split.

## Deploy on Amoy (when a test wallet exists)

This repository does not deploy anything by itself. There is no test wallet in git.

1. Create a **fresh test-only** wallet. Do not reuse a wallet that holds real POL or any other real asset.
2. Get free Amoy test POL from a public faucet, for example [Polygon faucet](https://faucet.polygon.technology/).
3. Copy `contracts/.env.example` to `contracts/.env` and fill in:
   - `AMOY_RPC_URL`
   - `DEPLOYER_PRIVATE_KEY`
   - optional recipient addresses (blank means the deployer receives that bucket)
4. From `contracts/`:

```bash
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.ts --network amoy
```

5. Optional: verify the source on [Polygonscan Amoy](https://amoy.polygonscan.com/) with `POLYGONSCAN_API_KEY`.

The website wallet stays simulated even after a testnet deploy.
