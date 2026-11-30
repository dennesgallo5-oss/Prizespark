import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { listingCategoryLabel, listingConditionLabel } from "@/lib/types";
import { requireSeller } from "@/server/auth/session";
import { listOwnListings } from "@/server/data/listings";

export const metadata = {
  title: "Your listings",
};

export default function SellerDashboardPage() {
  return (
    <Suspense fallback={<PageFallback title="Your listings" />}>
      <SellerDashboard />
    </Suspense>
  );
}

async function SellerDashboard() {
  const session = await requireSeller();
  const listings = await listOwnListings(session.userId);

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-paper">Your listings</h1>
          <p className="mt-2 max-w-3xl text-mist">
            Save a draft, publish it, or take it down. Prices, auctions, and campaigns
            are not part of this preview.
          </p>
        </div>
        <Link
          href="/sell/listings/new"
          className="inline-flex h-11 items-center justify-center rounded-full bg-electric-500 px-5 text-sm font-semibold text-navy-950 hover:bg-electric-400"
        >
          New listing
        </Link>
      </div>

      {listings.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          You have no listings yet.
        </p>
      ) : (
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => {
            const photo = listing.photos.find((item) => item.url);
            return (
              <li key={listing.id} className="overflow-hidden rounded-2xl border border-white/10 bg-navy-900">
                {photo?.url ? (
                  // Signed storage URLs expire and are not a fixed image host.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo.url} alt="" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center bg-navy-950 text-sm text-mist-dim">
                    No photo
                  </div>
                )}
                <div className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={listing.status} />
                  </div>
                  <h2 className="text-lg font-semibold text-paper">{listing.title}</h2>
                  <p className="text-sm text-mist">
                    {listingCategoryLabel(listing.category)} · {listingConditionLabel(listing.condition)}
                  </p>
                  <div className="flex flex-wrap gap-3 text-sm font-semibold">
                    <Link href={`/sell/listings/${listing.id}`} className="text-electric-300 hover:text-electric-400">
                      Edit
                    </Link>
                    {listing.status === "published" ? (
                      <Link href={`/listings/${listing.id}`} className="text-electric-300 hover:text-electric-400">
                        View public page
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
