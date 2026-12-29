import { ethers, network } from "hardhat";
import { assertAmoyChainId } from "./amoy-guard";
import {
  ADVISORS_CLIFF,
  ADVISORS_DURATION,
  ALLOCATIONS,
  BACKERS_CLIFF,
  BACKERS_DURATION,
  TEAM_CLIFF,
  TEAM_DURATION,
  assertAllocationSums,
  readAllocationRecipients,
} from "./allocation";

async function main() {
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  assertAmoyChainId(chainId);
  assertAllocationSums();

  if (!process.env.AMOY_RPC_URL?.trim()) {
    throw new Error("AMOY_RPC_URL is required. Copy contracts/.env.example to contracts/.env.");
  }
  if (!process.env.DEPLOYER_PRIVATE_KEY?.trim()) {
    throw new Error("DEPLOYER_PRIVATE_KEY is required. Use a fresh test-only wallet. Never commit the key.");
  }

  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY for the Amoy network.");
  }

  const recipients = readAllocationRecipients(deployer.address);
  for (const [bucket, address] of Object.entries(recipients)) {
    if (!ethers.isAddress(address)) {
      throw new Error(`Invalid address for ${bucket}: ${address}`);
    }
  }

  console.log(`Network: ${network.name} (chainId ${chainId})`);
  console.log(`Deployer: ${deployer.address}`);
  console.log("DRAFT / Amoy testnet only. Not a live token. No cash value.");

  const spark = await ethers.deployContract("Spark", deployer);
  await spark.waitForDeployment();
  const sparkAddress = await spark.getAddress();
  console.log(`Spark: ${sparkAddress}`);

  const start = BigInt((await ethers.provider.getBlock("latest"))!.timestamp);

  const teamVesting = await ethers.deployContract(
    "SparkCliffVesting",
    [recipients.team, start, TEAM_DURATION, TEAM_CLIFF],
    deployer,
  );
  await teamVesting.waitForDeployment();

  const backersVesting = await ethers.deployContract(
    "SparkCliffVesting",
    [recipients.backers, start, BACKERS_DURATION, BACKERS_CLIFF],
    deployer,
  );
  await backersVesting.waitForDeployment();

  const advisorsVesting = await ethers.deployContract(
    "SparkCliffVesting",
    [recipients.advisors, start, ADVISORS_DURATION, ADVISORS_CLIFF],
    deployer,
  );
  await advisorsVesting.waitForDeployment();

  const transfers: Array<[string, bigint]> = [
    [recipients.community, ALLOCATIONS.community],
    [recipients.treasury, ALLOCATIONS.treasury],
    [await teamVesting.getAddress(), ALLOCATIONS.team],
    [await backersVesting.getAddress(), ALLOCATIONS.backers],
    [recipients.liquidity, ALLOCATIONS.liquidity],
    [await advisorsVesting.getAddress(), ALLOCATIONS.advisors],
  ];

  for (const [to, amount] of transfers) {
    const tx = await spark.transfer(to, amount);
    await tx.wait();
  }

  const leftover = await spark.balanceOf(deployer.address);
  const deployerIsRecipient = Object.values(recipients).includes(deployer.address);
  if (!deployerIsRecipient && leftover !== 0n) {
    throw new Error(`Deployer still holds ${leftover.toString()} after allocation.`);
  }

  const distributed =
    (await spark.balanceOf(recipients.community)) +
    (await spark.balanceOf(recipients.treasury)) +
    (await spark.balanceOf(await teamVesting.getAddress())) +
    (await spark.balanceOf(await backersVesting.getAddress())) +
    (await spark.balanceOf(recipients.liquidity)) +
    (await spark.balanceOf(await advisorsVesting.getAddress()));

  // When several buckets share the deployer address, balances overlap. Check
  // the token total supply and that every bucket transfer succeeded instead.
  if ((await spark.totalSupply()) !== ALLOCATIONS.community + ALLOCATIONS.treasury + ALLOCATIONS.team + ALLOCATIONS.backers + ALLOCATIONS.liquidity + ALLOCATIONS.advisors) {
    throw new Error("Total supply does not match the allocation.");
  }

  console.log(`Community: ${recipients.community}`);
  console.log(`Treasury: ${recipients.treasury}`);
  console.log(`Team vesting: ${await teamVesting.getAddress()} (beneficiary ${recipients.team})`);
  console.log(`Backers vesting: ${await backersVesting.getAddress()} (beneficiary ${recipients.backers})`);
  console.log(`Liquidity: ${recipients.liquidity}`);
  console.log(`Advisors vesting: ${await advisorsVesting.getAddress()} (beneficiary ${recipients.advisors})`);
  console.log(`Distributed bucket units (may overlap if recipients repeat): ${distributed.toString()}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
