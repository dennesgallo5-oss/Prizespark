"use client";

import { useActionState } from "react";
import { removeSellerStatus } from "@/server/auth/actions";
import type { AuthFormState } from "@/lib/types";
import { SubmitButton } from "@/components/submit-button";

export function RemoveSellerForm({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<AuthFormState | undefined, FormData>(
    removeSellerStatus,
    undefined,
  );

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="userId" value={userId} />
      <SubmitButton pendingLabel="Removing…">Remove seller status</SubmitButton>
      <p className="max-w-xs text-xs leading-5 text-mist-dim">
        Sets this person back to buyer. The change is written to the activity log. This preview
        does not open a second application.
      </p>
      {state?.error ? (
        <p className="text-sm text-orange-300" role="alert">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p className="text-sm text-electric-300" role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
