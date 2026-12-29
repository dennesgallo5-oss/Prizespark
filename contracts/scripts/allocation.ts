export const SPK_DECIMALS = 18n;
export const SPK_UNIT = 10n ** SPK_DECIMALS;
export const TOTAL_SUPPLY = 10_000_000_000n * SPK_UNIT;

export const DAY = 24 * 60 * 60;
export const YEAR = 365 * DAY;
export const SIX_MONTHS = 182 * DAY;

export const TEAM_CLIFF = YEAR;
export const TEAM_DURATION = 4 * YEAR;
export const BACKERS_CLIFF = SIX_MONTHS;
export const BACKERS_DURATION = 2 * YEAR;
export const ADVISORS_CLIFF = SIX_MONTHS;
export const ADVISORS_DURATION = 2 * YEAR;

export const ALLOCATIONS = {
  community: 4_000_000_000n * SPK_UNIT,
  treasury: 2_000_000_000n * SPK_UNIT,
  team: 1_500_000_000n * SPK_UNIT,
  backers: 1_000_000_000n * SPK_UNIT,
  liquidity: 1_000_000_000n * SPK_UNIT,
  advisors: 500_000_000n * SPK_UNIT,
} as const;

export type AllocationKey = keyof typeof ALLOCATIONS;

export function allocationTotal(): bigint {
  return (
    ALLOCATIONS.community +
    ALLOCATIONS.treasury +
    ALLOCATIONS.team +
    ALLOCATIONS.backers +
    ALLOCATIONS.liquidity +
    ALLOCATIONS.advisors
  );
}

export function assertAllocationSums(): void {
  const total = allocationTotal();
  if (total !== TOTAL_SUPPLY) {
    throw new Error(
      `Allocation buckets sum to ${total.toString()} but total supply is ${TOTAL_SUPPLY.toString()}.`,
    );
  }
}

export type AllocationRecipients = Record<AllocationKey, string>;

export function readAllocationRecipients(deployer: string): AllocationRecipients {
  const fallback = deployer;
  return {
    community: process.env.SPK_COMMUNITY_ADDRESS?.trim() || fallback,
    treasury: process.env.SPK_TREASURY_ADDRESS?.trim() || fallback,
    team: process.env.SPK_TEAM_ADDRESS?.trim() || fallback,
    backers: process.env.SPK_BACKERS_ADDRESS?.trim() || fallback,
    liquidity: process.env.SPK_LIQUIDITY_ADDRESS?.trim() || fallback,
    advisors: process.env.SPK_ADVISORS_ADDRESS?.trim() || fallback,
  };
}
