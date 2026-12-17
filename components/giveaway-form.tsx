"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { FormNotice, TextField } from "@/components/text-field";
import { toUtcDateTimeLocal } from "@/lib/giveaway";
import type { FormState, Giveaway } from "@/lib/types";
import { saveGiveaway } from "@/server/giveaways/actions";

export function GiveawayForm({
  giveaway,
  sponsorNote,
}: {
  giveaway?: Giveaway;
  sponsorNote?: string;
}) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(saveGiveaway, undefined);
  const locked = giveaway ? giveaway.status !== "draft" : false;

  if (locked && giveaway) {
    return (
      <p className="text-sm leading-6 text-mist">
        This giveaway is published. The title, prize, dates, eligibility, entry limit, and draw
        settings are locked. They cannot be edited.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {giveaway ? <input type="hidden" name="giveawayId" value={giveaway.id} /> : null}
      {sponsorNote ? (
        <p className="rounded-xl bg-electric-500/10 px-4 py-3 text-sm text-electric-300">{sponsorNote}</p>
      ) : null}
      <TextField
        id="title"
        name="title"
        label="Title"
        defaultValue={giveaway?.title}
        error={state?.fieldErrors?.title}
      />
      <TextField
        id="prizeDescription"
        name="prizeDescription"
        label="Prize description"
        multiline
        rows={5}
        hint="Describe the sample prize. This preview does not award a real prize."
        defaultValue={giveaway?.prize_description}
        error={state?.fieldErrors?.prizeDescription}
      />
      <TextField
        id="eligibility"
        name="eligibility"
        label="Who can enter"
        multiline
        rows={4}
        defaultValue={giveaway?.eligibility_text}
        error={state?.fieldErrors?.eligibility}
      />
      <TextField
        id="cancellationRules"
        name="cancellationRules"
        label="Cancellation and failure rules"
        multiline
        rows={4}
        hint="Say when a host may cancel, and what happens if nobody enters."
        defaultValue={giveaway?.cancellation_rules}
        error={state?.fieldErrors?.cancellationRules}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="startsAt"
          name="startsAt"
          type="datetime-local"
          label="Starts (UTC)"
          step={60}
          defaultValue={giveaway ? toUtcDateTimeLocal(giveaway.starts_at) : undefined}
          error={state?.fieldErrors?.startsAt}
        />
        <TextField
          id="endsAt"
          name="endsAt"
          type="datetime-local"
          label="Ends (UTC)"
          step={60}
          defaultValue={giveaway ? toUtcDateTimeLocal(giveaway.ends_at) : undefined}
          error={state?.fieldErrors?.endsAt}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="maxEntries"
          name="maxEntries"
          type="number"
          label="Maximum entries"
          required={false}
          min={1}
          step={1}
          hint="Optional. Leave blank for no limit."
          defaultValue={giveaway?.max_entries === null || giveaway?.max_entries === undefined ? "" : String(giveaway.max_entries)}
          error={state?.fieldErrors?.maxEntries}
        />
        <TextField
          id="winnerCount"
          name="winnerCount"
          type="number"
          label="Number of winners"
          min={1}
          max={100}
          step={1}
          defaultValue={giveaway ? String(giveaway.winner_count) : "1"}
          error={state?.fieldErrors?.winnerCount}
        />
      </div>
      <p className="text-sm text-mist">
        Winner selection is a random draw. The secret seed is created when you publish, and only
        its fingerprint is shown until the draw.
      </p>
      <FormNotice error={state?.error} message={state?.message} />
      <GiveawayButtons canPublish={Boolean(giveaway)} />
    </form>
  );
}

function GiveawayButtons({ canPublish }: { canPublish: boolean }) {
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
      {canPublish ? (
        <button
          type="submit"
          name="intent"
          value="publish"
          disabled={pending}
          className="inline-flex h-11 items-center justify-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400 disabled:cursor-wait disabled:opacity-70"
        >
          Publish and lock the rules
        </button>
      ) : null}
    </div>
  );
}
