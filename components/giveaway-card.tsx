import Link from "next/link";
import { giveawayPhase } from "@/lib/giveaway";
import type { GiveawayWithPhotos } from "@/server/data/giveaways";
import { SponsoredBy } from "@/components/sponsored-by";
import { StatusPill } from "@/components/status-pill";
import { VerifiedHost } from "@/components/verified-host";

export function GiveawayCard({ giveaway }: { giveaway: GiveawayWithPhotos }) {
  const photo = giveaway.photos.find((item) => item.url);
  const phase = giveawayPhase(giveaway);

  return (
    <Link
      href={`/giveaways/${giveaway.id}`}
      className="overflow-hidden rounded-2xl border border-white/10 bg-navy-900 hover:border-electric-400/60"
    >
      {photo?.url ? (
        // Signed storage URLs expire and are not a fixed image host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.url} alt="" className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-navy-950 text-sm text-mist-dim">
          No prize photo
        </div>
      )}
      <div className="space-y-2 p-4">
        <StatusPill status={phase} />
        {giveaway.sponsor ? <SponsoredBy sponsor={giveaway.sponsor} compact linked={false} /> : null}
        <h2 className="text-lg font-semibold text-paper">{giveaway.title}</h2>
        {giveaway.host ? (
          <VerifiedHost
            name={giveaway.host.displayName}
            verified={giveaway.host.verified}
            showUnverifiedNote={!giveaway.sponsor}
          />
        ) : null}
        <p className="text-sm text-mist">
          {giveaway.entryCount} {giveaway.entryCount === 1 ? "entry" : "entries"}
          {giveaway.max_entries !== null ? ` · limit ${giveaway.max_entries}` : ""}
        </p>
      </div>
    </Link>
  );
}
