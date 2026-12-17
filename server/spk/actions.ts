"use server";

import { revalidatePath } from "next/cache";
import { SIMULATED_SPK_CAP } from "@/lib/spk";
import { SPK_REWARD_ACTIONS, type FormState } from "@/lib/types";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/server/auth/session";
import { readString } from "@/server/validation";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

export async function updateRewardRules(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const fieldErrors: Record<string, string> = {};
  const rules = SPK_REWARD_ACTIONS.map((action) => {
    const amount = readString(formData.get(`amount_${action}`));
    const enabled = readString(formData.get(`enabled_${action}`));
    if (!/^[0-9]+$/.test(amount) || amount.length > 11) {
      fieldErrors[action] = "Enter a whole number, zero or greater.";
    } else if (Number(amount) > SIMULATED_SPK_CAP) {
      fieldErrors[action] = "That amount is above the simulated test supply cap.";
    }
    if (enabled !== "on" && enabled !== "off") {
      fieldErrors[action] = "Choose on or off.";
    }
    return {
      action_key: action,
      amount,
      enabled: enabled === "on",
    };
  });

  if (Object.keys(fieldErrors).length > 0) {
    return { fieldErrors };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to change reward rules." };
    }
    if (session.profile?.role !== "admin") {
      return { error: "Only an administrator can change reward rules." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("update_spk_reward_rules", {
      p_rules: rules,
    });
    if (error) {
      return { error: friendlyRuleError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath("/admin/rewards");
  revalidatePath("/wallet");
  revalidatePath("/admin");
  return {
    message:
      "Reward rules saved. Rewards already on the ledger stay as they were. The change is in the activity log.",
  };
}

function friendlyRuleError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("only an admin")) {
    return "Only an administrator can change reward rules.";
  }
  if (lower.includes("whole number") || lower.includes("test supply cap")) {
    return "Enter a whole number from zero up to the simulated test supply cap.";
  }
  return "The reward rules could not be saved.";
}
