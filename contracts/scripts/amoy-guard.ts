export const AMOY_CHAIN_ID = 80002;
export const POLYGON_MAINNET_CHAIN_ID = 137;

export function assertAmoyChainId(chainId: number | bigint): void {
  const id = Number(chainId);
  if (id !== AMOY_CHAIN_ID) {
    throw new Error(
      `Refusing to deploy Spark. This script runs only on Polygon Amoy testnet (chainId ${AMOY_CHAIN_ID}). Got chainId ${id}. Polygon mainnet (${POLYGON_MAINNET_CHAIN_ID}) and every other network are blocked.`,
    );
  }
}
