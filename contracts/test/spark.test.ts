import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import {
  ADVISORS_CLIFF,
  ADVISORS_DURATION,
  ALLOCATIONS,
  BACKERS_CLIFF,
  BACKERS_DURATION,
  TEAM_CLIFF,
  TEAM_DURATION,
  TOTAL_SUPPLY,
  allocationTotal,
  assertAllocationSums,
} from "../scripts/allocation";

async function deployAllocated() {
  const [deployer, community, treasury, team, backers, liquidity, advisors] =
    await ethers.getSigners();

  const spark = await ethers.deployContract("Spark", deployer);
  await spark.waitForDeployment();

  const start = BigInt(await time.latest());

  const teamVesting = await ethers.deployContract("SparkCliffVesting", [
    team.address,
    start,
    TEAM_DURATION,
    TEAM_CLIFF,
  ]);
  const backersVesting = await ethers.deployContract("SparkCliffVesting", [
    backers.address,
    start,
    BACKERS_DURATION,
    BACKERS_CLIFF,
  ]);
  const advisorsVesting = await ethers.deployContract("SparkCliffVesting", [
    advisors.address,
    start,
    ADVISORS_DURATION,
    ADVISORS_CLIFF,
  ]);

  await spark.transfer(community.address, ALLOCATIONS.community);
  await spark.transfer(treasury.address, ALLOCATIONS.treasury);
  await spark.transfer(await teamVesting.getAddress(), ALLOCATIONS.team);
  await spark.transfer(await backersVesting.getAddress(), ALLOCATIONS.backers);
  await spark.transfer(liquidity.address, ALLOCATIONS.liquidity);
  await spark.transfer(await advisorsVesting.getAddress(), ALLOCATIONS.advisors);

  return {
    spark,
    deployer,
    community,
    treasury,
    team,
    backers,
    liquidity,
    advisors,
    teamVesting,
    backersVesting,
    advisorsVesting,
    start,
  };
}

describe("Spark token", () => {
  it("uses the Spark name, SPK symbol, and 18 decimals", async () => {
    const spark = await ethers.deployContract("Spark");
    expect(await spark.name()).to.equal("Spark");
    expect(await spark.symbol()).to.equal("SPK");
    expect(await spark.decimals()).to.equal(18);
  });

  it("mints exactly 10,000,000,000 SPK once at deployment", async () => {
    const [deployer] = await ethers.getSigners();
    const spark = await ethers.deployContract("Spark", deployer);
    expect(await spark.totalSupply()).to.equal(TOTAL_SUPPLY);
    expect(await spark.balanceOf(deployer.address)).to.equal(TOTAL_SUPPLY);
    expect(await spark.TOTAL_SUPPLY()).to.equal(TOTAL_SUPPLY);
  });

  it("exposes no mint, burn, pause, or owner functions", async () => {
    const spark = await ethers.deployContract("Spark");
    const names = spark.interface.fragments
      .filter((fragment) => fragment.type === "function")
      .map((fragment) => ("name" in fragment ? fragment.name : ""));

    for (const forbidden of [
      "mint",
      "burn",
      "burnFrom",
      "pause",
      "unpause",
      "owner",
      "transferOwnership",
      "renounceOwnership",
    ]) {
      expect(names, forbidden).to.not.include(forbidden);
    }
  });
});

describe("draft allocation", () => {
  it("sums exactly to the total supply", () => {
    expect(allocationTotal()).to.equal(TOTAL_SUPPLY);
    expect(() => assertAllocationSums()).to.not.throw();
  });

  it("sends each bucket the draft amount", async () => {
    const deployed = await deployAllocated();
    const { spark } = deployed;

    expect(await spark.balanceOf(deployed.community.address)).to.equal(ALLOCATIONS.community);
    expect(await spark.balanceOf(deployed.treasury.address)).to.equal(ALLOCATIONS.treasury);
    expect(await spark.balanceOf(await deployed.teamVesting.getAddress())).to.equal(ALLOCATIONS.team);
    expect(await spark.balanceOf(await deployed.backersVesting.getAddress())).to.equal(
      ALLOCATIONS.backers,
    );
    expect(await spark.balanceOf(deployed.liquidity.address)).to.equal(ALLOCATIONS.liquidity);
    expect(await spark.balanceOf(await deployed.advisorsVesting.getAddress())).to.equal(
      ALLOCATIONS.advisors,
    );
    expect(await spark.balanceOf(deployed.deployer.address)).to.equal(0n);
    expect(await spark.totalSupply()).to.equal(TOTAL_SUPPLY);
  });
});

describe("vesting", () => {
  it("releases nothing before the team cliff and the linear amounts after", async () => {
    const { spark, team, teamVesting, start } = await deployAllocated();
    const token = await spark.getAddress();

    await time.increaseTo(start + BigInt(TEAM_CLIFF) - 1n);
    expect(await teamVesting["releasable(address)"](token)).to.equal(0n);

    const cliffTs = start + BigInt(TEAM_CLIFF);
    await time.setNextBlockTimestamp(cliffTs);
    const atCliff = (ALLOCATIONS.team * BigInt(TEAM_CLIFF)) / BigInt(TEAM_DURATION);
    expect(await teamVesting["vestedAmount(address,uint64)"](token, cliffTs)).to.equal(atCliff);

    await teamVesting.connect(team)["release(address)"](token);
    expect(await spark.balanceOf(team.address)).to.equal(atCliff);

    const midway = start + BigInt(TEAM_CLIFF) + BigInt(TEAM_DURATION - TEAM_CLIFF) / 2n;
    await time.increaseTo(midway);
    const vestedMid = (ALLOCATIONS.team * (midway - start)) / BigInt(TEAM_DURATION);
    expect(await teamVesting["vestedAmount(address,uint64)"](token, midway)).to.equal(vestedMid);

    await time.increaseTo(start + BigInt(TEAM_DURATION));
    await teamVesting.connect(team)["release(address)"](token);
    expect(await spark.balanceOf(team.address)).to.equal(ALLOCATIONS.team);
    expect(await teamVesting["releasable(address)"](token)).to.equal(0n);
  });

  it("releases nothing before the backer and advisor cliffs and the full amount at the end", async () => {
    const { spark, backers, advisors, backersVesting, advisorsVesting, start } =
      await deployAllocated();
    const token = await spark.getAddress();

    await time.increaseTo(start + BigInt(BACKERS_CLIFF) - 1n);
    expect(await backersVesting["releasable(address)"](token)).to.equal(0n);
    expect(await advisorsVesting["releasable(address)"](token)).to.equal(0n);

    const cliffTs = start + BigInt(BACKERS_CLIFF);
    await time.setNextBlockTimestamp(cliffTs);
    const backersAtCliff = (ALLOCATIONS.backers * BigInt(BACKERS_CLIFF)) / BigInt(BACKERS_DURATION);
    const advisorsAtCliff =
      (ALLOCATIONS.advisors * BigInt(ADVISORS_CLIFF)) / BigInt(ADVISORS_DURATION);
    expect(await backersVesting["vestedAmount(address,uint64)"](token, cliffTs)).to.equal(
      backersAtCliff,
    );
    expect(await advisorsVesting["vestedAmount(address,uint64)"](token, cliffTs)).to.equal(
      advisorsAtCliff,
    );

    const midway = start + BigInt(BACKERS_DURATION) / 2n;
    await time.increaseTo(midway);
    expect(await backersVesting["vestedAmount(address,uint64)"](token, midway)).to.equal(
      (ALLOCATIONS.backers * (midway - start)) / BigInt(BACKERS_DURATION),
    );

    await time.increaseTo(start + BigInt(BACKERS_DURATION));
    await backersVesting.connect(backers)["release(address)"](token);
    await advisorsVesting.connect(advisors)["release(address)"](token);
    expect(await spark.balanceOf(backers.address)).to.equal(ALLOCATIONS.backers);
    expect(await spark.balanceOf(advisors.address)).to.equal(ALLOCATIONS.advisors);
  });
});
