import Link from "next/link";
import type { BrandSponsorView } from "@/lib/types";

export function SponsoredBy({
  sponsor,
  compact = false,
  linked = true,
}: {
  sponsor: BrandSponsorView;
  compact?: boolean;
  linked?: boolean;
}) {
  const name = linked ? (
    <Link href={`/brands/${sponsor.id}`} className="font-semibold text-paper hover:text-electric-300">
      {sponsor.companyName}
    </Link>
  ) : (
    <span className="font-semibold text-paper">{sponsor.companyName}</span>
  );

  return (
    <p className={`flex items-center gap-2 text-sm text-mist ${compact ? "" : "mt-3"}`}>
      {sponsor.logoUrl ? (
        // Signed storage URLs expire and are not a fixed image host.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={sponsor.logoUrl}
          alt=""
          className="h-8 w-8 shrink-0 rounded-full border border-white/15 object-cover"
        />
      ) : (
        <span className="h-8 w-8 shrink-0 rounded-full border border-white/15 bg-navy-950" aria-hidden="true" />
      )}
      <span>Sponsored by {name}</span>
    </p>
  );
}
