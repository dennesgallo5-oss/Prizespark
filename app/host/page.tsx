import { Suspense } from "react";
import Link from "next/link";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { giveawayPhase } from "@/lib/giveaway";
import { SponsoredBy } from "@/components/sponsored-by";
import { requireGiveawayHost } from "@/server/auth/session";
import { listHostGiveaways } from "@/server/data/giveaways";

export const metadata = {
  title: "Your giveaways",
};

export default function HostDashboardPage() {
  return (
    <Suspense fallback={<PageFallback title="Your giveaways" />}>
      <HostDashboard />
    </Suspense>
  );
}

async function HostDashboard() {
  const session = await requireGiveawayHost();
  const giveaways = await listHostGiveaways(session.userId);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-paper">Your giveaways</h1>
          <p className="mt-2 max-w-3xl text-mist">
            Drafts stay private. Publishing locks the rules and posts the seed fingerprint.
            A verified brand&apos;s giveaway is labeled Sponsored by that brand. The label cannot
            be removed. These are sample prizes only.
          </p>
        </div>
        <Link
          href="/giveaways/new"
          className="inline-flex h-11 items-center justify-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400"
        >
          New giveaway
        </Link>
      </div>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      {giveaways.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          You have no giveaways yet.
        </p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {giveaways.map((giveaway) => {
            const photo = giveaway.photos.find((item) => item.url);
            const phase = giveawayPhase(giveaway);
            return (
              <li key={giveaway.id} className="overflow-hidden rounded-2xl border border-white/10 bg-navy-900">
                {photo?.url ? (
                  // Signed storage URLs expire and are not a fixed image host.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo.url} alt="" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center bg-navy-950 text-sm text-mist-dim">
                    No prize photo
                  </div>
                )}
                <div className="space-y-3 p-4">
                  <StatusPill status={phase} />
                  {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} compact /> : null}
                  <h2 className="text-lg font-semibold text-paper">{giveaway.title}</h2>
                  <p className="text-sm text-mist">
                    {giveaway.entryCount} {giveaway.entryCount === 1 ? "entry" : "entries"}
                  </p>
                  <div className="flex flex-wrap gap-3 text-sm font-semibold">
                    <Link href={`/giveaways/${giveaway.id}/edit`} className="text-electric-300 hover:text-electric-400">
                      {giveaway.status === "draft" ? "Edit" : "View"}
                    </Link>
                    {giveaway.status !== "draft" ? (
                      <Link href={`/giveaways/${giveaway.id}`} className="text-electric-300 hover:text-electric-400">
                        Public page
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
