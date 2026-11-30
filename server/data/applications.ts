import "server-only";

import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isApplicationStatus, type SellerApplication } from "@/lib/types";

const APPLICATION_COLUMNS =
  "id, user_id, business_name, contact_info, description, status, decision_reason, decided_by, decided_at, created_at, updated_at";

function asApplication(row: SellerApplication): SellerApplication | null {
  if (!isApplicationStatus(row.status)) {
    return null;
  }
  return row;
}

export async function getSellerApplicationForUser(userId: string): Promise<SellerApplication | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seller_applications")
    .select(APPLICATION_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new Error("Could not load the application.");
  }

  if (!data) {
    return null;
  }

  return asApplication(data as SellerApplication);
}

export async function listSellerApplications(): Promise<SellerApplication[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seller_applications")
    .select(APPLICATION_COLUMNS)
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    throw new Error("Could not load applications.");
  }

  return (data as SellerApplication[]).flatMap((row) => {
    const application = asApplication(row);
    return application ? [application] : [];
  });
}
