import type { Auction, AuctionOutcome, AuctionStatus, Bid } from "@/lib/types";
import { MAX_AUCTION_CENTS } from "@/lib/types";

export type AuctionPhase = "bidding" | "awaiting_settlement" | "won" | "reserve_not_met" | "no_bids";

export function auctionPhase(
  auction: { status: string; outcome: string | null; ends_at: string },
  now = Date.now(),
): AuctionPhase {
  if (auction.status === "settled") {
    if (auction.outcome === "won") {
      return "won";
    }
    if (auction.outcome === "reserve_not_met") {
      return "reserve_not_met";
    }
    return "no_bids";
  }
  if (now >= new Date(auction.ends_at).getTime()) {
    return "awaiting_settlement";
  }
  return "bidding";
}

export function reserveLabel(auction: { has_reserve: boolean; reserve_met: boolean }): string {
  if (!auction.has_reserve) {
    return "No reserve";
  }
  if (auction.reserve_met) {
    return "Reserve met";
  }
  return "Reserve not met";
}

export function minimumNextBidCents(auction: {
  bid_count: number;
  starting_bid_cents: number;
  high_bid_cents: number | null;
  min_increment_cents: number;
}): number | null {
  const minimum =
    auction.bid_count === 0 || auction.high_bid_cents === null
      ? auction.starting_bid_cents
      : auction.high_bid_cents + auction.min_increment_cents;
  if (!Number.isSafeInteger(minimum) || minimum < 1 || minimum > MAX_AUCTION_CENTS) {
    return null;
  }
  return minimum;
}

function asInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function asStatus(value: unknown): AuctionStatus | null {
  return value === "open" || value === "settled" ? value : null;
}

function asOutcome(value: unknown): AuctionOutcome | null {
  return value === "won" || value === "reserve_not_met" || value === "no_bids" ? value : null;
}

export function asAuction(row: Record<string, unknown>): Auction | null {
  const status = asStatus(row.status);
  const starting = asInt(row.starting_bid_cents);
  const increment = asInt(row.min_increment_cents);
  const bidCount = asInt(row.bid_count);
  if (
    typeof row.id !== "string" ||
    typeof row.listing_id !== "string" ||
    typeof row.seller_id !== "string" ||
    typeof row.listing_title !== "string" ||
    typeof row.ends_at !== "string" ||
    typeof row.has_reserve !== "boolean" ||
    typeof row.reserve_met !== "boolean" ||
    typeof row.terms_locked !== "boolean" ||
    typeof row.created_at !== "string" ||
    typeof row.updated_at !== "string" ||
    status === null ||
    starting === null ||
    increment === null ||
    bidCount === null
  ) {
    return null;
  }

  const outcome = row.outcome === null ? null : asOutcome(row.outcome);
  if (row.outcome !== null && outcome === null) {
    return null;
  }

  const high = row.high_bid_cents === null ? null : asInt(row.high_bid_cents);
  if (row.high_bid_cents !== null && high === null) {
    return null;
  }

  const commissionBps = asInt(row.commission_bps);
  if (commissionBps === null || commissionBps < 0 || commissionBps > 5000) {
    return null;
  }

  return {
    id: row.id,
    listing_id: row.listing_id,
    seller_id: row.seller_id,
    listing_title: row.listing_title,
    starting_bid_cents: starting,
    min_increment_cents: increment,
    ends_at: row.ends_at,
    has_reserve: row.has_reserve,
    reserve_met: row.reserve_met,
    status,
    outcome,
    high_bid_cents: high,
    high_bidder_id: typeof row.high_bidder_id === "string" ? row.high_bidder_id : null,
    bid_count: bidCount,
    terms_locked: row.terms_locked,
    winning_bid_id: typeof row.winning_bid_id === "string" ? row.winning_bid_id : null,
    winner_id: typeof row.winner_id === "string" ? row.winner_id : null,
    winner_name: typeof row.winner_name === "string" ? row.winner_name : null,
    settled_at: typeof row.settled_at === "string" ? row.settled_at : null,
    commission_bps: commissionBps,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function asBid(row: Record<string, unknown>): Bid | null {
  const amount = asInt(row.amount_cents);
  if (
    typeof row.id !== "string" ||
    typeof row.auction_id !== "string" ||
    typeof row.bidder_id !== "string" ||
    typeof row.bidder_name !== "string" ||
    typeof row.created_at !== "string" ||
    amount === null
  ) {
    return null;
  }
  return {
    id: row.id,
    auction_id: row.auction_id,
    bidder_id: row.bidder_id,
    bidder_name: row.bidder_name,
    amount_cents: amount,
    created_at: row.created_at,
  };
}
