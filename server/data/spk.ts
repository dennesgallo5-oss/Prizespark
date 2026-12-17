import "server-only";

import { asSpkAmount, rewardRuleOrder } from "@/lib/spk";
import { createClient } from "@/lib/supabase/server";
import {
  isSpkRewardAction,
  type SpkLedgerEntry,
  type SpkRewardRule,
} from "@/lib/types";

const LEDGER_COLUMNS =
  "id, user_id, action_type, source_id, amount, giveaway_id, auction_id, created_at";

function asLedger(row: SpkLedgerEntry): SpkLedgerEntry | null {
  if (!isSpkRewardAction(row.action_type)) {
    return null;
  }
  return {
    ...row,
    amount: asSpkAmount(row.amount),
  };
}

export async function readMySpkBalance(): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_spk_balance");
  if (error) {
    throw new Error("Could not load the simulated SPK balance.");
  }
  return asSpkAmount(data ?? 0);
}

export async function listMyLedger(userId: string): Promise<SpkLedgerEntry[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spk_ledger_entries")
    .select(LEDGER_COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new Error("Could not load the simulated SPK ledger.");
  }

  return (data as SpkLedgerEntry[]).flatMap((row) => {
    const entry = asLedger(row);
    return entry ? [entry] : [];
  });
}

export async function listRewardRules(): Promise<SpkRewardRule[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spk_reward_rules")
    .select("action_key, amount, enabled, updated_at");

  if (error) {
    throw new Error("Could not load the reward rules.");
  }

  return (data as SpkRewardRule[])
    .flatMap((row) => {
      if (!isSpkRewardAction(row.action_key)) {
        return [];
      }
      return [
        {
          action_key: row.action_key,
          amount: asSpkAmount(row.amount),
          enabled: Boolean(row.enabled),
          updated_at: row.updated_at,
        },
      ];
    })
    .sort((a, b) => rewardRuleOrder(a.action_key) - rewardRuleOrder(b.action_key));
}

export async function readSpkSupply(): Promise<{ issued: number; cap: number }> {
  const supabase = await createClient();
  const [issued, cap] = await Promise.all([
    supabase.rpc("spk_supply_issued"),
    supabase.rpc("spk_supply_cap"),
  ]);

  if (issued.error || cap.error) {
    throw new Error("Could not load the simulated SPK supply.");
  }

  return {
    issued: asSpkAmount(issued.data ?? 0),
    cap: asSpkAmount(cap.data ?? 0),
  };
}

export type AdminLedgerRow = SpkLedgerEntry & {
  personName: string;
  personEmail: string;
};

export async function listRecentLedger(): Promise<AdminLedgerRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("spk_ledger_entries")
    .select(LEDGER_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error("Could not load recent simulated SPK ledger entries.");
  }

  const entries = (data as SpkLedgerEntry[]).flatMap((row) => {
    const entry = asLedger(row);
    return entry ? [entry] : [];
  });
  const userIds = [...new Set(entries.map((entry) => entry.user_id))];
  const names = new Map<string, { name: string; email: string }>();

  if (userIds.length > 0) {
    const profiles = await supabase
      .from("profiles")
      .select("id, display_name, email")
      .in("id", userIds);
    if (profiles.error) {
      throw new Error("Could not load the people on the ledger.");
    }
    for (const profile of profiles.data ?? []) {
      names.set(profile.id, { name: profile.display_name, email: profile.email });
    }
  }

  return entries.map((entry) => {
    const person = names.get(entry.user_id);
    return {
      ...entry,
      personName: person?.name ?? "Removed account",
      personEmail: person?.email ?? "",
    };
  });
}
