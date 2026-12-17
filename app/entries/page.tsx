import { Suspense } from "react";
import Link from "next/link";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { formatUtc, giveawayPhase } from "@/lib/giveaway";
import { requireSession } from "@/server/auth/session";
import { listMyEntries } from "@/server/data/giveaways";

export const metadata = {
  title: "My entries",
};

export default function MyEntriesPage() {
  return (
    <Suspense fallback={<PageFallback title="My entries" />}>
      <MyEntriesScreen />
    </Suspense>
  );
}

async function MyEntriesScreen() {
  const session = await requireSession();
  const entries = await listMyEntries(session.userId);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">My entries</h1>
      <p className="mt-2 text-mist">Each account can enter a giveaway once. Entry is free.</p>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      {entries.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          You have not entered a giveaway yet.{" "}
          <Link href="/giveaways" className="font-semibold text-electric-300 hover:text-electric-400">
            Browse giveaways
          </Link>
        </p>
      ) : (
        <ul className="mt-8 space-y-3">
          {entries.map((entry) => {
            const phase = giveawayPhase(entry.giveaway);
            return (
              <li key={entry.entryId} className="rounded-2xl border border-white/10 bg-navy-900 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={phase} />
                  {entry.place ? (
                    <span className="text-xs font-semibold text-electric-300">You placed {entry.place}</span>
                  ) : null}
                </div>
                {entry.sponsor ? (
                  <div className="mt-2">
                    <SponsoredBy sponsor={entry.sponsor} compact />
                  </div>
                ) : null}
                <h2 className="mt-2 text-lg font-semibold text-paper">
                  <Link href={`/giveaways/${entry.giveaway.id}`} className="hover:text-electric-300">
                    {entry.giveaway.title}
                  </Link>
                </h2>
                <p className="mt-1 text-sm text-mist">Entered {formatUtc(entry.createdAt)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
