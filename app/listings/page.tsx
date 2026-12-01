import { Suspense } from "react";
import { ListingCard } from "@/components/listing-card";
import { PageFallback } from "@/components/page-fallback";
import { listAuctionedListingIds } from "@/server/data/auctions";
import { listPublishedListings } from "@/server/data/listings";

export const metadata = {
  title: "Listings",
};

export default function ListingsPage() {
  return (
    <Suspense fallback={<PageFallback title="Listings" />}>
      <ListingsScreen />
    </Suspense>
  );
}

async function ListingsScreen() {
  const [listings, auctionedIds] = await Promise.all([
    listPublishedListings(),
    listAuctionedListingIds(),
  ]);
  const auctioned = new Set(auctionedIds);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-semibold text-paper">Listings</h1>
      <p className="mt-2 max-w-3xl text-mist">
        Published listings only. Drafts stay with the seller. Nothing here has a
        price, and nothing is for sale.
      </p>
      {listings.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          No published listings yet.
        </p>
      ) : (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => (
            <ListingCard key={listing.id} listing={listing} hasAuction={auctioned.has(listing.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
