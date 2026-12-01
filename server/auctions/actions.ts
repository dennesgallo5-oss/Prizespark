"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/types";
import { isMissingSupabaseEnv } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { getSessionProfile } from "@/server/auth/session";
import {
  isUuid,
  parseUtcDateTimeLocal,
  readString,
  validateAuctionEnd,
  validateAuctionMoney,
  validateOptionalReserve,
} from "@/server/validation";

const NOT_CONNECTED =
  "This preview is not connected to a database yet. Add the Supabase settings from .env.example and restart the site.";

function friendlyAuctionError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("auction terms are locked")) {
    return "Those terms are locked. The first bid froze the starting bid, the minimum raise, the end time, and the reserve.";
  }
  if (lower.includes("only a verified seller can start")) {
    return "Only a verified seller can start an auction.";
  }
  if (lower.includes("only a published listing")) {
    return "Publish the listing before starting an auction.";
  }
  if (lower.includes("own published listing") || lower.includes("own auction")) {
    return "You can only auction your own listing.";
  }
  if (lower.includes("already has an auction") || lower.includes("duplicate")) {
    return "This listing already has an auction.";
  }
  if (lower.includes("sellers cannot bid")) {
    return "Sellers cannot bid on their own auction.";
  }
  if (lower.includes("bid is below the minimum")) {
    return "That bid is too low. It has to meet the starting bid, or the current high bid plus the minimum raise.";
  }
  if (lower.includes("too large") || lower.includes("preview maximum")) {
    return "That bid is above the $1,000,000 preview maximum.";
  }
  if (lower.includes("bidding has ended")) {
    return "Bidding has ended.";
  }
  if (lower.includes("already settled")) {
    return "This auction is already settled.";
  }
  if (lower.includes("only after the end")) {
    return "Settlement can run only after the end time.";
  }
  if (lower.includes("already run") || lower.includes("only once")) {
    return "This auction has already been settled.";
  }
  if (lower.includes("reserve must be at least")) {
    return "The reserve has to be at least the starting bid.";
  }
  if (lower.includes("end time must be at least")) {
    return "The end time must be at least one minute away.";
  }
  if (lower.includes("end time is too far")) {
    return "The end time must be within a year.";
  }
  if (lower.includes("starting bid")) {
    return "Enter a starting bid from $0.01 to $1,000,000.00.";
  }
  if (lower.includes("minimum raise")) {
    return "Enter a minimum raise from $0.01 to $1,000,000.00.";
  }
  if (lower.includes("sign in")) {
    return "Sign in again to continue.";
  }
  if (lower.includes("bids cannot be changed")) {
    return "Bids cannot be changed.";
  }
  return "That could not be saved.";
}

function revalidateAuction(id: string, listingId?: string) {
  revalidatePath("/auctions");
  revalidatePath(`/auctions/${id}`);
  revalidatePath("/bids");
  revalidatePath("/sell");
  revalidatePath("/admin/auctions");
  revalidatePath("/listings");
  if (listingId) {
    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/sell/listings/${listingId}`);
    revalidatePath(`/sell/listings/${listingId}/auction`);
  }
}

function readTerms(formData: FormData) {
  const startingBid = validateAuctionMoney(readString(formData.get("startingBid")));
  const minIncrement = validateAuctionMoney(readString(formData.get("minIncrement")));
  const endsAt = parseUtcDateTimeLocal(readString(formData.get("endsAt")));
  const reserve =
    startingBid === null
      ? "invalid"
      : validateOptionalReserve(readString(formData.get("reserve")), startingBid);

  return {
    startingBid,
    minIncrement,
    endsAt,
    reserve,
    fieldErrors: {
      startingBid:
        startingBid === null ? "Enter a starting bid from $0.01 to $1,000,000.00." : undefined,
      minIncrement:
        minIncrement === null ? "Enter a minimum raise from $0.01 to $1,000,000.00." : undefined,
      endsAt: validateAuctionEnd(endsAt) ?? undefined,
      reserve:
        reserve === "invalid"
          ? "Leave this blank for no reserve, or enter an amount at least as high as the starting bid."
          : undefined,
    },
  };
}

export async function saveAuction(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const listingId = readString(formData.get("listingId"));
  const auctionId = readString(formData.get("auctionId"));
  const terms = readTerms(formData);

  if (!isUuid(listingId)) {
    return { error: "That listing could not be found.", fieldErrors: terms.fieldErrors };
  }
  if (auctionId && !isUuid(auctionId)) {
    return { error: "That auction could not be found.", fieldErrors: terms.fieldErrors };
  }
  if (
    terms.fieldErrors.startingBid ||
    terms.fieldErrors.minIncrement ||
    terms.fieldErrors.endsAt ||
    terms.fieldErrors.reserve ||
    terms.startingBid === null ||
    terms.minIncrement === null ||
    terms.reserve === "invalid" ||
    !terms.endsAt
  ) {
    return { fieldErrors: terms.fieldErrors };
  }

  let savedId = auctionId;

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in again to save this auction.", fieldErrors: terms.fieldErrors };
    }
    if (session.profile?.role !== "seller") {
      return { error: "Only a verified seller can start an auction.", fieldErrors: terms.fieldErrors };
    }

    const supabase = await createClient();
    const args = {
      p_starting_bid_cents: terms.startingBid,
      p_min_increment_cents: terms.minIncrement,
      p_ends_at: terms.endsAt,
      p_reserve_cents: terms.reserve,
    };

    if (auctionId) {
      const updated = await supabase.rpc("update_auction_terms", {
        p_auction_id: auctionId,
        ...args,
      });
      if (updated.error) {
        return { error: friendlyAuctionError(updated.error.message), fieldErrors: terms.fieldErrors };
      }
    } else {
      const created = await supabase.rpc("create_auction", {
        p_listing_id: listingId,
        ...args,
      });
      if (created.error || typeof created.data !== "string") {
        return {
          error: friendlyAuctionError(created.error?.message ?? "insert failed"),
          fieldErrors: terms.fieldErrors,
        };
      }
      savedId = created.data;
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  if (!savedId) {
    return { error: "That auction could not be saved." };
  }

  revalidateAuction(savedId, listingId);
  if (!auctionId) {
    redirect(`/auctions/${savedId}`);
  }
  return { message: "Terms saved. They lock when the first bid is placed." };
}

export async function placeBid(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const auctionId = readString(formData.get("auctionId"));
  const amount = validateAuctionMoney(readString(formData.get("amount")));

  if (!isUuid(auctionId)) {
    return { error: "That auction could not be found." };
  }
  if (amount === null) {
    return { fieldErrors: { amount: "Enter a bid from $0.01 to $1,000,000.00." } };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in to bid." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("place_bid", {
      p_auction_id: auctionId,
      p_amount_cents: amount,
    });
    if (error) {
      return { error: friendlyAuctionError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateAuction(auctionId);
  return { message: "Bid placed. It cannot be taken back. No real money moved." };
}

export async function settleAuction(
  _state: FormState | undefined,
  formData: FormData,
): Promise<FormState> {
  const auctionId = readString(formData.get("auctionId"));
  if (!isUuid(auctionId)) {
    return { error: "That auction could not be found." };
  }

  try {
    const session = await getSessionProfile();
    if (!session) {
      return { error: "Sign in to settle this auction." };
    }

    const supabase = await createClient();
    const { error } = await supabase.rpc("settle_auction", { p_auction_id: auctionId });
    if (error) {
      return { error: friendlyAuctionError(error.message) };
    }
  } catch (error) {
    if (isMissingSupabaseEnv(error)) {
      return { error: NOT_CONNECTED };
    }
    throw error;
  }

  revalidateAuction(auctionId);
  return {
    message:
      "Settlement is finished. The highest bid won only if the reserve was met. You did not choose the winner. No payment was taken.",
  };
}
