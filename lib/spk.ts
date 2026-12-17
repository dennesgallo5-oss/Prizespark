import { SPK_REWARD_ACTIONS, isSpkRewardAction, type SpkRewardAction } from "@/lib/types";

/** Simulated test supply only. Must match public.spk_supply_cap(). Pending final tokenomics approval. */
export const SIMULATED_SPK_CAP = 10_000_000_000;

export const SIMULATED_SPK_NOTICE =
  "Simulated test tokens only — no cash value, not a real cryptocurrency, pending legal and tokenomics approval";

export const SIMULATED_SPK_SUPPLY_LABEL =
  "Simulated test supply only — pending final tokenomics";

export const SPK_REWARD_LABELS: Record<SpkRewardAction, string> = {
  giveaway_entry: "Entering a giveaway",
  giveaway_win: "Winning a giveaway",
  auction_win: "Winning an auction (reserve met)",
  account_verified: "Getting verified as a seller or brand",
};

export const SPK_LEDGER_LABELS: Record<SpkRewardAction, string> = {
  giveaway_entry: "Entered a giveaway",
  giveaway_win: "Won a giveaway",
  auction_win: "Won an auction",
  account_verified: "Account verified",
};

export function formatSpk(amount: number): string {
  const whole = Math.trunc(amount);
  const grouped = String(Math.abs(whole)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${whole < 0 ? "-" : ""}${grouped}`;
}

export function asSpkAmount(value: unknown): number {
  if (typeof value === "bigint") {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  throw new Error("Could not read a simulated SPK amount.");
}

export function rewardRuleOrder(action: SpkRewardAction): number {
  return SPK_REWARD_ACTIONS.indexOf(action);
}

export function ledgerReason(action: string): string {
  if (isSpkRewardAction(action)) {
    return SPK_LEDGER_LABELS[action];
  }
  return action;
}
