"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { decideSellerApplication } from "@/server/marketplace/actions";
import type { FormState } from "@/lib/types";
import { FormNotice } from "@/components/text-field";

export function ApplicationDecisionForm({ applicationId }: { applicationId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    decideSellerApplication,
    undefined,
  );

  return (
    <form action={formAction} className="mt-4 space-y-3">
      <input type="hidden" name="applicationId" value={applicationId} />
      <div className="space-y-1.5">
        <label htmlFor={`reason-${applicationId}`} className="block text-sm font-medium text-mist">
          Reason
        </label>
        <textarea
          id={`reason-${applicationId}`}
          name="reason"
          rows={3}
          className="w-full rounded-xl border border-white/15 bg-navy-950 px-3 py-2 text-paper placeholder:text-mist-dim"
          placeholder="Required to reject or to ask for more information."
          aria-invalid={state?.fieldErrors?.reason ? true : undefined}
          aria-describedby={state?.fieldErrors?.reason ? `reason-${applicationId}-error` : undefined}
        />
        {state?.fieldErrors?.reason ? (
          <p id={`reason-${applicationId}-error`} className="text-sm text-orange-300">
            {state.fieldErrors.reason}
          </p>
        ) : null}
      </div>
      <DecisionButtons />
      <FormNotice error={state?.error} message={state?.message} />
    </form>
  );
}

function DecisionButtons() {
  const { pending } = useFormStatus();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <button
        type="submit"
        name="decision"
        value="approved"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400 disabled:cursor-wait disabled:opacity-70"
      >
        {pending ? "Saving…" : "Approve"}
      </button>
      <button
        type="submit"
        name="decision"
        value="more_info"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400 disabled:cursor-wait disabled:opacity-70"
      >
        Ask for more information
      </button>
      <button
        type="submit"
        name="decision"
        value="rejected"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-full bg-orange-500 px-5 text-sm font-semibold text-navy-950 hover:bg-orange-400 disabled:cursor-wait disabled:opacity-70"
      >
        Reject
      </button>
    </div>
  );
}
