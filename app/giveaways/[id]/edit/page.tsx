import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelGiveawayForm } from "@/components/giveaway-actions";
import { GiveawayForm } from "@/components/giveaway-form";
import { GiveawayPhotoManager } from "@/components/giveaway-photo-form";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { GiveawayRules } from "@/components/giveaway-rules";
import { PageFallback } from "@/components/page-fallback";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { giveawayPhase } from "@/lib/giveaway";
import { requireGiveawayHost } from "@/server/auth/session";
import { getHostGiveaway } from "@/server/data/giveaways";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Edit giveaway",
};

export default function EditGiveawayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Edit giveaway" />}>
      <EditGiveaway params={params} />
    </Suspense>
  );
}

async function EditGiveaway({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireGiveawayHost();
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const giveaway = await getHostGiveaway(id, session.userId);
  if (!giveaway) {
    notFound();
  }

  const phase = giveawayPhase(giveaway);
  const locked = giveaway.status !== "draft";

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/host" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Your giveaways
      </Link>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">{locked ? giveaway.title : "Edit giveaway"}</h1>
        <StatusPill status={phase} />
      </div>
      {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} /> : null}
      <p className="mt-2 text-mist">
        {locked
          ? "The rules are locked. You can still cancel a published giveaway if the published rules allow it."
          : "Save the draft, add photos, then publish. Publishing locks the prize, dates, eligibility, entry limit, and draw."}
      </p>
      <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        {locked ? (
          <GiveawayRules giveaway={giveaway} entryCount={giveaway.entryCount} />
        ) : (
          <GiveawayForm
            giveaway={giveaway}
            sponsorNote={
              giveaway.sponsor
                ? `Sponsored by ${giveaway.sponsor.companyName}. This label cannot be removed.`
                : undefined
            }
          />
        )}
      </div>
      <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <h2 className="text-lg font-semibold text-paper">Prize photos</h2>
        <div className="mt-4">
          <GiveawayPhotoManager giveawayId={giveaway.id} photos={giveaway.photos} locked={locked} />
        </div>
      </section>
      {giveaway.status !== "draft" ? (
        <p className="mt-6 text-sm">
          <Link href={`/giveaways/${giveaway.id}`} className="font-semibold text-electric-300 hover:text-electric-400">
            View the public page
          </Link>
        </p>
      ) : null}
      {giveaway.status === "published" ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Cancel</h2>
          <div className="mt-4">
            <CancelGiveawayForm giveawayId={giveaway.id} rules={giveaway.cancellation_rules} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
