import { expect } from "chai";
import { AMOY_CHAIN_ID, POLYGON_MAINNET_CHAIN_ID, assertAmoyChainId } from "../scripts/amoy-guard";

describe("Amoy deploy guard", () => {
  it("allows Polygon Amoy chainId 80002", () => {
    expect(() => assertAmoyChainId(AMOY_CHAIN_ID)).to.not.throw();
    expect(() => assertAmoyChainId(80002n)).to.not.throw();
  });

  it("rejects Polygon mainnet 137 and every other chain", () => {
    expect(() => assertAmoyChainId(POLYGON_MAINNET_CHAIN_ID)).to.throw(/80002/);
    expect(() => assertAmoyChainId(137)).to.throw(/Polygon mainnet/);
    expect(() => assertAmoyChainId(1)).to.throw(/chainId 1/);
    expect(() => assertAmoyChainId(31337)).to.throw(/31337/);
    expect(() => assertAmoyChainId(80001)).to.throw(/80001/);
  });
});
