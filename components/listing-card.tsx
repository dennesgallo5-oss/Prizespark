import Link from "next/link";
import { listingCategoryLabel, listingConditionLabel } from "@/lib/types";
import type { ListingWithPhotos } from "@/server/data/listings";

export function ListingCard({
  listing,
  hasAuction = false,
}: {
  listing: ListingWithPhotos;
  hasAuction?: boolean;
}) {
  const photo = listing.photos.find((item) => item.url);

  return (
    <Link
      href={`/listings/${listing.id}`}
      className="overflow-hidden rounded-2xl border border-white/10 bg-navy-900 hover:border-electric-400/60"
    >
      {photo?.url ? (
        // Signed storage URLs expire and are not a fixed image host.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.url} alt="" className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-navy-950 text-sm text-mist-dim">
          No photo
        </div>
      )}
      <div className="space-y-2 p-4">
        <h2 className="text-lg font-semibold text-paper">{listing.title}</h2>
        <p className="text-sm text-mist">
          {listingCategoryLabel(listing.category)} · {listingConditionLabel(listing.condition)}
          {hasAuction ? " · Sample auction" : ""}
        </p>
      </div>
    </Link>
  );
}
