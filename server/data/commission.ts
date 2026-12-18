import "server-only";

import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { CommissionRecordView, CommissionSummary } from "@/lib/types";

const RECORD_COLUMNS =
  "id, auction_id, seller_id, buyer_id, gross_amount_cents, commission_bps, commission_amount_cents, seller_net_cents, buyer_fee_cents, created_at";

type RecordRow = {
  id: string;
  auction_id: string;
  seller_id: string;
  buyer_id: string;
  gross_amount_cents: number | string;
  commission_bps: number | string;
  commission_amount_cents: number | string;
  seller_net_cents: number | string;
  buyer_fee_cents: number | string;
  created_at: string;
};

function asCents(value: number | string | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(parsed) ? parsed : 0;
}

export async function readPlatformCommissionBps(): Promise<number> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("platform_commission_settings")
    .select("commission_bps")
    .eq("id", "active")
    .maybeSingle();

  const commissionBps = typeof data?.commission_bps === "number" ? data.commission_bps : Number(data?.commission_bps);
  if (error || !Number.isInteger(commissionBps)) {
    throw new Error("Could not load the seller commission rate.");
  }
  return commissionBps;
}

export async function readCommissionSummary(): Promise<CommissionSummary> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("commission_summary");
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) {
    throw new Error("Could not load the simulated commission totals.");
  }

  return {
    grossCents: asCents(row.gross_cents),
    commissionCents: asCents(row.commission_cents),
    sellerNetCents: asCents(row.seller_net_cents),
    recordCount: asCents(row.record_count),
  };
}

export async function listCommissionRecords(): Promise<CommissionRecordView[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("commission_records")
    .select(RECORD_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    throw new Error("Could not load commission records.");
  }

  const records = (data ?? []) as RecordRow[];
  if (records.length === 0) {
    return [];
  }

  const auctionIds = [...new Set(records.map((row) => row.auction_id))];
  const sellerIds = [...new Set(records.map((row) => row.seller_id))];
  const [auctions, profiles] = await Promise.all([
    supabase.from("auctions").select("id, listing_title, winner_name").in("id", auctionIds),
    supabase.from("profiles").select("id, display_name").in("id", sellerIds),
  ]);

  const titles = new Map<string, { title: string; buyerName: string | null }>();
  for (const auction of auctions.data ?? []) {
    if (typeof auction.id === "string") {
      titles.set(auction.id, {
        title: typeof auction.listing_title === "string" ? auction.listing_title : "Auction",
        buyerName: typeof auction.winner_name === "string" ? auction.winner_name : null,
      });
    }
  }

  const sellers = new Map<string, string>();
  for (const profile of profiles.data ?? []) {
    if (typeof profile.id === "string" && typeof profile.display_name === "string") {
      sellers.set(profile.id, profile.display_name);
    }
  }

  return records.map((row) => {
    const auction = titles.get(row.auction_id);
    return {
      id: row.id,
      auctionId: row.auction_id,
      listingTitle: auction?.title ?? "Auction",
      sellerName: sellers.get(row.seller_id) ?? null,
      buyerName: auction?.buyerName ?? null,
      grossAmountCents: asCents(row.gross_amount_cents),
      commissionBps: asCents(row.commission_bps),
      commissionAmountCents: asCents(row.commission_amount_cents),
      sellerNetCents: asCents(row.seller_net_cents),
      buyerFeeCents: asCents(row.buyer_fee_cents),
      createdAt: row.created_at,
    };
  });
}
