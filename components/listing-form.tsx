"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveListing } from "@/server/marketplace/actions";
import {
  LISTING_CATEGORIES,
  LISTING_CONDITIONS,
  type FormState,
  type Listing,
} from "@/lib/types";
import { FormNotice, SelectField, TextField } from "@/components/text-field";

export function ListingForm({ listing }: { listing?: Listing }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    saveListing,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {listing ? <input type="hidden" name="listingId" value={listing.id} /> : null}
      <TextField
        id="title"
        name="title"
        label="Title"
        defaultValue={listing?.title}
        error={state?.fieldErrors?.title}
      />
      <TextField
        id="description"
        name="description"
        label="Description"
        multiline
        rows={6}
        hint="What the item is. No price. Up to 4,000 characters."
        defaultValue={listing?.description}
        error={state?.fieldErrors?.description}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="category"
          name="category"
          label="Category"
          defaultValue={listing?.category ?? "other"}
          options={LISTING_CATEGORIES}
          error={state?.fieldErrors?.category}
        />
        <SelectField
          id="condition"
          name="condition"
          label="Condition"
          defaultValue={listing?.condition ?? "good"}
          options={LISTING_CONDITIONS}
          error={state?.fieldErrors?.condition}
        />
      </div>
      <FormNotice error={state?.error} message={state?.message} />
      <ListingButtons published={listing?.status === "published"} />
    </form>
  );
}

function ListingButtons({ published }: { published: boolean }) {
  const { pending } = useFormStatus();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <button
        type="submit"
        name="intent"
        value="draft"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-paper hover:border-electric-400 disabled:cursor-wait disabled:opacity-70"
      >
        {pending ? "Saving…" : "Save draft"}
      </button>
      <button
        type="submit"
        name="intent"
        value="publish"
        disabled={pending}
        className="inline-flex h-11 items-center justify-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400 disabled:cursor-wait disabled:opacity-70"
      >
        Publish
      </button>
      {published ? (
        <button
          type="submit"
          name="intent"
          value="unpublish"
          disabled={pending}
          className="inline-flex h-11 items-center justify-center rounded-full bg-orange-500 px-5 text-sm font-semibold text-navy-950 hover:bg-orange-400 disabled:cursor-wait disabled:opacity-70"
        >
          Unpublish
        </button>
      ) : null}
    </div>
  );
}
