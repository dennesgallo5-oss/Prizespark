import "server-only";

import { connection } from "next/server";
import { asAuction, asBid } from "@/lib/auction";
import { createClient } from "@/lib/supabase/server";
import type { Auction, AuctionSeller, Bid } from "@/lib/types";

const AUCTION_COLUMNS = [
  "id",
  "listing_id",
  "seller_id",
  "listing_title",
  "starting_bid_cents",
  "min_increment_cents",
  "ends_at",
  "has_reserve",
  "reserve_met",
  "status",
  "outcome",
  "high_bid_cents",
  "high_bidder_id",
  "bid_count",
  "terms_locked",
  "winning_bid_id",
  "winner_id",
  "winner_name",
  "settled_at",
  "commission_bps",
  "created_at",
  "updated_at",
].join(", ");

const BID_COLUMNS = "id, auction_id, bidder_id, bidder_name, amount_cents, created_at";

function rowsOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

async function sellerNames(ids: string[]): Promise<Map<string, AuctionSeller>> {
  const names = new Map<string, AuctionSeller>();
  if (ids.length === 0) {
    return names;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("auction_seller_names", { p_ids: ids });
  if (error || !Array.isArray(data)) {
    return names;
  }

  for (const row of data as { auction_id?: string; display_name?: string; verified?: boolean }[]) {
    if (typeof row.auction_id === "string" && typeof row.display_name === "string") {
      names.set(row.auction_id, {
        displayName: row.display_name,
        verified: row.verified === true,
      });
    }
  }
  return names;
}

export type AuctionSummary = Auction & {
  seller: AuctionSeller | null;
};

async function withSellers(auctions: Auction[]): Promise<AuctionSummary[]> {
  const names = await sellerNames(auctions.map((auction) => auction.id));
  return auctions.map((auction) => ({
    ...auction,
    seller: names.get(auction.id) ?? null,
  }));
}

export async function listAuctions(): Promise<AuctionSummary[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("auctions")
    .select(AUCTION_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load auctions.");
  }

  const auctions = rowsOf(data).flatMap((row) => {
    const auction = asAuction(row);
    return auction ? [auction] : [];
  });
  return withSellers(auctions);
}

export async function getAuction(id: string): Promise<AuctionSummary | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("auctions")
    .select(AUCTION_COLUMNS)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error("Could not load that auction.");
  }
  if (!data) {
    return null;
  }

  const auction = asAuction(data as unknown as Record<string, unknown>);
  if (!auction) {
    return null;
  }
  const [summary] = await withSellers([auction]);
  return summary ?? null;
}

export async function getAuctionForListing(listingId: string): Promise<Auction | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("auctions")
    .select(AUCTION_COLUMNS)
    .eq("listing_id", listingId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  return asAuction(data as unknown as Record<string, unknown>);
}

export async function listAuctionedListingIds(): Promise<string[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.from("auctions").select("listing_id").limit(1000);
  if (error || !data) {
    return [];
  }
  return data.flatMap((row) => (typeof row.listing_id === "string" ? [row.listing_id] : []));
}

export async function listAuctionBids(auctionId: string): Promise<Bid[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bids")
    .select(BID_COLUMNS)
    .eq("auction_id", auctionId)
    .order("created_at", { ascending: false })
    .order("amount_cents", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load bids.");
  }

  return rowsOf(data).flatMap((row) => {
    const bid = asBid(row);
    return bid ? [bid] : [];
  });
}

export async function listMyBids(userId: string): Promise<Array<Bid & { auction: Auction | null }>> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bids")
    .select(BID_COLUMNS)
    .eq("bidder_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load your bids.");
  }

  const bids = rowsOf(data).flatMap((row) => {
    const bid = asBid(row);
    return bid ? [bid] : [];
  });
  const auctionIds = [...new Set(bids.map((bid) => bid.auction_id))];
  const auctions = new Map<string, Auction>();

  if (auctionIds.length > 0) {
    const loaded = await supabase.from("auctions").select(AUCTION_COLUMNS).in("id", auctionIds);
    if (!loaded.error) {
      for (const row of rowsOf(loaded.data)) {
        const auction = asAuction(row);
        if (auction) {
          auctions.set(auction.id, auction);
        }
      }
    }
  }

  return bids.map((bid) => ({
    ...bid,
    auction: auctions.get(bid.auction_id) ?? null,
  }));
}

export async function listSellerAuctions(sellerId: string): Promise<Auction[]> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("auctions")
    .select(AUCTION_COLUMNS)
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error("Could not load your auctions.");
  }

  return rowsOf(data).flatMap((row) => {
    const auction = asAuction(row);
    return auction ? [auction] : [];
  });
}

export async function listOwnReserves(): Promise<Map<string, number>> {
  await connection();
  const supabase = await createClient();
  const reserves = new Map<string, number>();
  const { data, error } = await supabase.from("auction_reserves").select("auction_id, reserve_cents");
  if (error || !data) {
    return reserves;
  }
  for (const row of data) {
    const cents =
      typeof row.reserve_cents === "number"
        ? row.reserve_cents
        : typeof row.reserve_cents === "string" && /^\d+$/.test(row.reserve_cents)
          ? Number(row.reserve_cents)
          : null;
    if (typeof row.auction_id === "string" && cents !== null) {
      reserves.set(row.auction_id, cents);
    }
  }
  return reserves;
}

export async function getOwnReserveCents(auctionId: string): Promise<number | null> {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("auction_reserves")
    .select("reserve_cents")
    .eq("auction_id", auctionId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  if (typeof data.reserve_cents === "number") {
    return data.reserve_cents;
  }
  if (typeof data.reserve_cents === "string" && /^\d+$/.test(data.reserve_cents)) {
    return Number(data.reserve_cents);
  }
  return null;
}
