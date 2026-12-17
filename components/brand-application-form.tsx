"use client";

import { useActionState } from "react";
import { saveBrandApplication } from "@/server/brands/actions";
import type { BrandApplication, FormState } from "@/lib/types";
import { FormNotice, TextField } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";

export function BrandApplicationForm({
  application,
  logoOnly = false,
}: {
  application?: BrandApplication;
  logoOnly?: boolean;
}) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(saveBrandApplication, undefined);
  const resubmit = application?.status === "more_info";

  return (
    <form action={formAction} className="space-y-4" encType="multipart/form-data" noValidate>
      {logoOnly ? (
        <>
          <input type="hidden" name="companyName" value={application?.company_name ?? ""} />
          <input type="hidden" name="website" value={application?.website ?? ""} />
        </>
      ) : (
        <>
          <TextField
            id="companyName"
            name="companyName"
            label="Company name"
            autoComplete="organization"
            defaultValue={application?.company_name}
            error={state?.fieldErrors?.companyName}
          />
          <TextField
            id="website"
            name="website"
            label="Website"
            type="url"
            autoComplete="url"
            hint="A full https address, such as https://brand.example.test."
            defaultValue={application?.website}
            error={state?.fieldErrors?.website}
          />
        </>
      )}
      <div className="space-y-1.5">
        <label htmlFor="logo" className="block text-sm font-medium text-mist">
          Logo
        </label>
        <input
          id="logo"
          name="logo"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="block w-full text-sm text-mist file:mr-3 file:rounded-full file:border-0 file:bg-electric-500 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-navy-950"
          aria-invalid={state?.fieldErrors?.logo ? true : undefined}
          aria-describedby={state?.fieldErrors?.logo ? "logo-error" : "logo-hint"}
        />
        <p id="logo-hint" className="text-sm text-mist-dim">
          JPEG, PNG, WEBP, or GIF, up to 5 MB. One logo.
          {resubmit ? " Leave this empty to keep the current logo." : ""}
        </p>
        {state?.fieldErrors?.logo ? (
          <p id="logo-error" className="text-sm text-orange-300">
            {state.fieldErrors.logo}
          </p>
        ) : null}
      </div>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel={logoOnly ? "Saving logo…" : resubmit ? "Sending…" : "Submitting…"}>
        {logoOnly ? "Save logo" : resubmit ? "Update and resubmit" : "Submit application"}
      </SubmitButton>
    </form>
  );
}
