"use client";

import { useActionState } from "react";
import { FormNotice, TextField } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";
import { formatSimulatedMoney } from "@/lib/money";
import type { FormState } from "@/lib/types";
import { placeBid, settleAuction } from "@/server/auctions/actions";

export function PlaceBidForm({
  auctionId,
  minimumCents,
}: {
  auctionId: string;
  minimumCents: number | null;
}) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(placeBid, undefined);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="auctionId" value={auctionId} />
      <p className="text-sm leading-6 text-mist">
        {minimumCents === null
          ? "This preview will not take a bid above $1,000,000.00."
          : `Your bid must be at least ${formatSimulatedMoney(minimumCents)}. It is simulated money, and it cannot be taken back.`}
      </p>
      <TextField
        id="amount"
        name="amount"
        label="Your bid (simulated dollars)"
        inputMode="decimal"
        error={state?.fieldErrors?.amount}
      />
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Placing bid…">Place simulated bid</SubmitButton>
    </form>
  );
}

export function SettleAuctionForm({ auctionId }: { auctionId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(settleAuction, undefined);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="auctionId" value={auctionId} />
      <p className="text-sm leading-6 text-mist">
        Settle this auction. PrizeSpark keeps the highest bid only if the reserve was met.
        Otherwise there is no winner. You cannot choose the outcome. No payment is taken.
      </p>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Settling…">Settle auction</SubmitButton>
    </form>
  );
}
