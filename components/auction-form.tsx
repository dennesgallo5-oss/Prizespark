"use client";

import { useActionState } from "react";
import { FormNotice, TextField } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";
import { SellerCommissionNotice } from "@/components/seller-commission-notice";
import { centsToMoneyInput } from "@/lib/money";
import { toUtcDateTimeLocal } from "@/lib/giveaway";
import type { Auction, FormState } from "@/lib/types";
import { saveAuction } from "@/server/auctions/actions";

export function AuctionForm({
  listingId,
  auction,
  reserveCents,
  commissionBps,
  commissionLocked = false,
}: {
  listingId: string;
  auction?: Auction;
  reserveCents?: number | null;
  commissionBps: number;
  commissionLocked?: boolean;
}) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(saveAuction, undefined);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="listingId" value={listingId} />
      {auction ? <input type="hidden" name="auctionId" value={auction.id} /> : null}
      <TextField
        id="startingBid"
        name="startingBid"
        label="Starting bid (simulated dollars)"
        inputMode="decimal"
        hint="From $0.01 to $1,000,000.00. The first bid must be at least this amount."
        defaultValue={auction ? centsToMoneyInput(auction.starting_bid_cents) : undefined}
        error={state?.fieldErrors?.startingBid}
      />
      <TextField
        id="minIncrement"
        name="minIncrement"
        label="Minimum raise (simulated dollars)"
        inputMode="decimal"
        hint="Each later bid must beat the high bid by at least this much."
        defaultValue={auction ? centsToMoneyInput(auction.min_increment_cents) : undefined}
        error={state?.fieldErrors?.minIncrement}
      />
      <TextField
        id="endsAt"
        name="endsAt"
        type="datetime-local"
        label="Ends (UTC)"
        step={60}
        hint="At least 2 minutes from now, and within a year. Times are UTC."
        defaultValue={auction ? toUtcDateTimeLocal(auction.ends_at) : undefined}
        error={state?.fieldErrors?.endsAt}
      />
      <TextField
        id="reserve"
        name="reserve"
        label="Reserve (optional, hidden)"
        inputMode="decimal"
        required={false}
        hint="Leave blank for no reserve. Buyers will not see this amount. They will see whether a reserve exists and whether it has been met. If you set one, it must be at least the starting bid."
        defaultValue={typeof reserveCents === "number" ? centsToMoneyInput(reserveCents) : undefined}
        error={state?.fieldErrors?.reserve}
      />
      <SellerCommissionNotice commissionBps={commissionBps} locked={commissionLocked} />
      <div className="rounded-2xl border border-white/10 bg-navy-950 px-4 py-3 text-sm leading-6 text-mist">
        Buyers will see the starting bid, the minimum raise, the end time, and whether a reserve
        exists. They will not see the reserve amount. The first bid locks every term, including the
        reserve. The seller commission percentage locks when the auction is created, even before
        the first bid. Bids use simulated money and cannot be taken back.
      </div>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Saving…">{auction ? "Save terms" : "Start auction"}</SubmitButton>
    </form>
  );
}
