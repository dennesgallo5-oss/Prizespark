import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";
import { AMOY_CHAIN_ID } from "./scripts/amoy-guard";

dotenv.config();

function amoyAccounts(): string[] {
  const key = process.env.DEPLOYER_PRIVATE_KEY?.trim();
  if (!key) {
    return [];
  }
  return [key.startsWith("0x") ? key : `0x${key}`];
}

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    amoy: {
      url: process.env.AMOY_RPC_URL?.trim() || "",
      chainId: AMOY_CHAIN_ID,
      accounts: amoyAccounts(),
    },
  },
  etherscan: {
    apiKey: {
      polygonAmoy: process.env.POLYGONSCAN_API_KEY?.trim() || "",
    },
    customChains: [
      {
        network: "polygonAmoy",
        chainId: AMOY_CHAIN_ID,
        urls: {
          apiURL: "https://api-amoy.polygonscan.com/api",
          browserURL: "https://amoy.polygonscan.com",
        },
      },
    ],
  },
};

export default config;
