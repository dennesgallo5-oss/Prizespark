import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelGiveawayForm, RunDrawForm } from "@/components/giveaway-actions";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { GiveawayRules } from "@/components/giveaway-rules";
import { PageFallback } from "@/components/page-fallback";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { VerifiedHost } from "@/components/verified-host";
import { VerifyDraw } from "@/components/verify-draw";
import { giveawayPhase } from "@/lib/giveaway";
import { requireRole } from "@/server/auth/session";
import { getAdminGiveaway } from "@/server/data/giveaways";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Giveaway",
};

export default function AdminGiveawayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Giveaway" />}>
      <AdminGiveaway params={params} />
    </Suspense>
  );
}

async function AdminGiveaway({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("admin");
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const giveaway = await getAdminGiveaway(id);
  if (!giveaway) {
    notFound();
  }

  const phase = giveawayPhase(giveaway);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/admin/giveaways" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        All giveaways
      </Link>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">{giveaway.title}</h1>
        <StatusPill status={phase} />
      </div>
      {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} /> : null}
      {giveaway.host ? (
        <VerifiedHost
          name={giveaway.host.displayName}
          verified={giveaway.host.verified}
          showUnverifiedNote={!giveaway.sponsor}
        />
      ) : null}
      <p className="mt-3 text-sm text-mist">
        Read only. Running the draw does not let you pick a winner. Cancelling records a reason and leaves the entries in place.
      </p>
      <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
        <GiveawayRules giveaway={giveaway} entryCount={giveaway.entryCount} />
      </div>
      {giveaway.status !== "draft" ? (
        <p className="mt-6 text-sm">
          <Link href={`/giveaways/${giveaway.id}`} className="font-semibold text-electric-300 hover:text-electric-400">
            Open the public page
          </Link>
        </p>
      ) : null}
      {phase === "ended" ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Draw</h2>
          <div className="mt-3">
            <RunDrawForm giveawayId={giveaway.id} />
          </div>
        </section>
      ) : null}
      {giveaway.status === "published" ? (
        <section className="mt-6 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <h2 className="text-lg font-semibold text-paper">Cancel</h2>
          <div className="mt-4">
            <CancelGiveawayForm giveawayId={giveaway.id} rules={giveaway.cancellation_rules} />
          </div>
        </section>
      ) : null}
      {phase === "drawn" && giveaway.revealed_seed && giveaway.seed_commitment && giveaway.draw_proof ? (
        <div className="mt-6">
          <VerifyDraw
            seed={giveaway.revealed_seed}
            commitment={giveaway.seed_commitment}
            proof={giveaway.draw_proof}
          />
        </div>
      ) : null}
    </div>
  );
}
