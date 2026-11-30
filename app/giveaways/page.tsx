import { Suspense } from "react";
import { GiveawayCard } from "@/components/giveaway-card";
import { GiveawayPreviewNotice } from "@/components/giveaway-notice";
import { PageFallback } from "@/components/page-fallback";
import { listPublicGiveaways } from "@/server/data/giveaways";

export const metadata = {
  title: "Giveaways",
};

export default function GiveawaysPage() {
  return (
    <Suspense fallback={<PageFallback title="Giveaways" />}>
      <GiveawaysScreen />
    </Suspense>
  );
}

async function GiveawaysScreen() {
  const giveaways = await listPublicGiveaways();

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Giveaways</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Published giveaways only. Read the full rules on a giveaway before you enter.
        Entry is free. Nothing here is a real prize.
      </p>
      <div className="mt-4">
        <GiveawayPreviewNotice />
      </div>
      {giveaways.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No published giveaways yet.
        </p>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {giveaways.map((giveaway) => (
            <GiveawayCard key={giveaway.id} giveaway={giveaway} />
          ))}
        </div>
      )}
    </div>
  );
}
