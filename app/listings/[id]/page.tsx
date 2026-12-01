import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageFallback } from "@/components/page-fallback";
import { listingCategoryLabel, listingConditionLabel } from "@/lib/types";
import { getAuctionForListing } from "@/server/data/auctions";
import { getPublishedListing } from "@/server/data/listings";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Listing",
};

export default function ListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Listing" />}>
      <ListingDetail params={params} />
    </Suspense>
  );
}

async function ListingDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const listing = await getPublishedListing(id);
  if (!listing) {
    notFound();
  }
  const auction = await getAuctionForListing(listing.id);

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/listings" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        All listings
      </Link>
      <h1 className="mt-4 text-3xl font-semibold text-paper">{listing.title}</h1>
      <p className="mt-2 text-sm text-mist">
        {listingCategoryLabel(listing.category)} · {listingConditionLabel(listing.condition)}
      </p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {listing.photos.length === 0 ? (
          <div className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim sm:col-span-2">
            No photo
          </div>
        ) : (
          listing.photos.map((photo) =>
            photo.url ? (
              // Signed storage URLs expire and are not a fixed image host.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={photo.url}
                alt=""
                className="aspect-[4/3] w-full rounded-2xl border border-white/10 object-cover"
              />
            ) : (
              <div
                key={photo.id}
                className="flex aspect-[4/3] items-center justify-center rounded-2xl border border-white/10 bg-navy-900 text-sm text-mist-dim"
              >
                Photo unavailable
              </div>
            ),
          )
        )}
      </div>
      <p className="mt-6 whitespace-pre-wrap text-base leading-7 text-mist">{listing.description}</p>
      {auction ? (
        <p className="mt-6 text-sm text-mist">
          This listing has a sample auction. Bids are simulated and do not buy the item.{" "}
          <Link href={`/auctions/${auction.id}`} className="font-semibold text-electric-300 hover:text-electric-400">
            View the auction
          </Link>
        </p>
      ) : (
        <p className="mt-6 text-sm text-mist-dim">
          This preview does not show a price. The item is not for sale.
        </p>
      )}
    </div>
  );
}
