"use client";

import { useActionState } from "react";
import { FormNotice, TextField } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "@/lib/types";
import { cancelGiveaway, enterGiveaway, runGiveawayDraw } from "@/server/giveaways/actions";

export function EnterGiveawayForm({ giveawayId }: { giveawayId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(enterGiveaway, undefined);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="giveawayId" value={giveawayId} />
      <p className="text-sm text-mist">Entry is free. One entry per account.</p>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Entering…">Enter</SubmitButton>
    </form>
  );
}

export function RunDrawForm({ giveawayId }: { giveawayId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(runGiveawayDraw, undefined);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="giveawayId" value={giveawayId} />
      <p className="text-sm leading-6 text-mist">
        Run the draw. PrizeSpark picks the winners from the hidden seed and the final entry list.
        You cannot choose the winner.
      </p>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Running…">Run the draw</SubmitButton>
    </form>
  );
}

export function CancelGiveawayForm({
  giveawayId,
  rules,
}: {
  giveawayId: string;
  rules: string;
}) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(cancelGiveaway, undefined);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="giveawayId" value={giveawayId} />
      <p className="text-sm leading-6 text-mist">
        Cancel only for a reason that fits the published rules. Entries stay in the activity log.
      </p>
      <p className="whitespace-pre-wrap rounded-xl bg-navy-950 px-3 py-2 text-sm text-mist">{rules}</p>
      <TextField
        id={`reason-${giveawayId}`}
        name="reason"
        label="Reason this cancellation follows the published rules"
        multiline
        rows={3}
        error={state?.fieldErrors?.reason}
      />
      <FormNotice error={state?.error} message={state?.message} />
      <button
        type="submit"
        className="inline-flex h-11 items-center justify-center rounded-full bg-orange-500 px-5 text-sm font-semibold text-navy-950 hover:bg-orange-400"
      >
        Cancel giveaway
      </button>
    </form>
  );
}
