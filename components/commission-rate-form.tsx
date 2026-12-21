"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FormNotice, TextField } from "@/components/text-field";
import { bpsToPercentInput, formatCommissionPercent } from "@/lib/commission";
import type { FormState } from "@/lib/types";
import { updateCommissionRate } from "@/server/commission/actions";

export function CommissionRateForm({ commissionBps }: { commissionBps: number }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    updateCommissionRate,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-4">
      <TextField
        id="commissionPercent"
        name="commissionPercent"
        label="Seller commission percentage"
        inputMode="decimal"
        hint={`Now ${formatCommissionPercent(commissionBps)}. Enter a number from 0 to 50. Up to two decimal places. 5 means 5%.`}
        defaultValue={bpsToPercentInput(commissionBps)}
        error={state?.fieldErrors?.commissionPercent}
      />
      <label className="flex items-start gap-3 text-sm leading-6 text-mist">
        <input
          type="checkbox"
          name="confirm"
          value="yes"
          className="mt-1 h-4 w-4 rounded border-white/20 bg-navy-950"
        />
        <span>
          I confirm this new rate applies only to auctions created after this change. Auctions
          already created keep their locked rate, and past commission records stay as they were.
          This change is written to the activity log.
        </span>
      </label>
      <p className="text-sm text-mist-dim">
        You can change the active rate. You cannot edit or delete a commission record.
      </p>
      <SubmitButton pendingLabel="Saving…">Save seller commission</SubmitButton>
      <FormNotice error={state?.error} message={state?.message} />
    </form>
  );
}
