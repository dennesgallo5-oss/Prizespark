"use client";

import { useActionState } from "react";
import { saveSellerApplication } from "@/server/marketplace/actions";
import type { FormState, SellerApplication } from "@/lib/types";
import { FormNotice, TextField } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";

export function ApplicationForm({ application }: { application?: SellerApplication }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    saveSellerApplication,
    undefined,
  );
  const resubmit = application?.status === "more_info";

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <TextField
        id="businessName"
        name="businessName"
        label="Business name"
        autoComplete="organization"
        defaultValue={application?.business_name}
        error={state?.fieldErrors?.businessName}
      />
      <TextField
        id="contactInfo"
        name="contactInfo"
        label="Contact information"
        autoComplete="email"
        hint="An email, a phone number, or both. Do not send identity documents."
        defaultValue={application?.contact_info}
        error={state?.fieldErrors?.contactInfo}
      />
      <TextField
        id="description"
        name="description"
        label="Short description"
        multiline
        hint="What you would like to list. Up to 1,000 characters."
        defaultValue={application?.description}
        error={state?.fieldErrors?.description}
      />
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel={resubmit ? "Sending…" : "Submitting…"}>
        {resubmit ? "Update and resubmit" : "Submit application"}
      </SubmitButton>
    </form>
  );
}
