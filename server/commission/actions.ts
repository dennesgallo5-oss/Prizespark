"use server";

import { revalidatePath } from "next/cache";
import { formatCommissionPercent, parseCommissionPercent } from "@/lib/commission";
import type { FormState } from "@/lib/types";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/server/auth/session";
import { readString } from "@/server/validation";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

export async function updateCommissionRate(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const percent = readString(formData.get("commissionPercent"));
  const confirmed = readString(formData.get("confirm")) === "yes";
  const commissionBps = parseCommissionPercent(percent);

  if (!confirmed) {
    return {
      error:
        "Confirm that this rate applies only to auctions created after the change. Auctions already created keep their locked rate.",
      fieldErrors: {
        commissionPercent:
          commissionBps === null
            ? "Enter a percentage from 0 to 50, with up to two decimal places."
            : undefined,
      },
    };
  }

  if (commissionBps === null) {
    return {
      fieldErrors: {
        commissionPercent: "Enter a percentage from 0 to 50, with up to two decimal places.",
      },
    };
  }

  let changed = false;

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to change the seller commission rate." };
    }
    if (session.profile?.role !== "admin") {
      return { error: "Only an administrator can change the seller commission rate." };
    }

    const supabase = await createClient();
    const { data, error } = await supabase.rpc("update_platform_commission", {
      p_commission_bps: commissionBps,
    });
    if (error) {
      return { error: friendlyCommissionError(error.message) };
    }
    changed = data === true;
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidatePath("/admin/commission");
  revalidatePath("/admin");
  revalidatePath("/sell", "layout");

  if (!changed) {
    return { message: "That is already the active rate. Nothing was changed." };
  }

  return {
    message: `The seller commission rate is now ${formatCommissionPercent(commissionBps)}. It applies to auctions created from now on. Auctions already created keep their locked rate, and past commission records stay as they were. The change is in the activity log.`,
  };
}

function friendlyCommissionError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("only an admin")) {
    return "Only an administrator can change the seller commission rate.";
  }
  if (lower.includes("0%") || lower.includes("50%") || lower.includes("basis")) {
    return "Enter a percentage from 0 to 50.";
  }
  return "That rate could not be saved.";
}
