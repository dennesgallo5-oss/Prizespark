"use client";

import { useActionState } from "react";
import { removeBrandStatus } from "@/server/brands/actions";
import type { FormState } from "@/lib/types";
import { SubmitButton } from "@/components/submit-button";

export function RemoveBrandForm({ userId }: { userId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(removeBrandStatus, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="userId" value={userId} />
      <SubmitButton pendingLabel="Removing…">Remove brand status</SubmitButton>
      <p className="max-w-xs text-xs leading-5 text-mist-dim">
        Sets this person back to buyer. The public page stays up without the verified badge. The
        change is written to the activity log. This preview does not open a second application.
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
