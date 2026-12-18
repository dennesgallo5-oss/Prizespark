import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuctionForm } from "@/components/auction-form";
import { AuctionTerms } from "@/components/auction-terms";
import { PageFallback } from "@/components/page-fallback";
import { StatusPill } from "@/components/status-pill";
import { auctionPhase } from "@/lib/auction";
import { requireSeller } from "@/server/auth/session";
import { getAuctionForListing, getOwnReserveCents } from "@/server/data/auctions";
import { readPlatformCommissionBps } from "@/server/data/commission";
import { getOwnListing } from "@/server/data/listings";
import { isUuid } from "@/server/validation";

export const metadata = {
  title: "Auction this listing",
};

export default function AuctionListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Auction this listing" />}>
      <AuctionListing params={params} />
    </Suspense>
  );
}

async function AuctionListing({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSeller();
  const { id } = await params;
  if (!isUuid(id)) {
    notFound();
  }

  const listing = await getOwnListing(id, session.userId);
  if (!listing) {
    notFound();
  }

  const auction = await getAuctionForListing(listing.id);
  const reserveCents = auction ? await getOwnReserveCents(auction.id) : null;
  const commissionBps = auction ? auction.commission_bps : await readPlatformCommissionBps();
  const editable = auction !== null && !auction.terms_locked && auctionPhase(auction) === "bidding";

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href="/sell" className="text-sm font-semibold text-electric-300 hover:text-electric-400">
        Your listings
      </Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold text-paper">Auction this listing</h1>
        {auction ? <StatusPill status={auctionPhase(auction)} /> : <StatusPill status={listing.status} />}
      </div>
      <p className="mt-2 text-mist">
        {listing.title}. Bids are simulated. Buyers see every term except the reserve amount.
      </p>

      {listing.status !== "published" ? (
        <p className="mt-8 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
          Publish this listing before starting an auction.
        </p>
      ) : auction && !editable ? (
        <div className="mt-8 space-y-4">
          <AuctionTerms auction={auction} reserveCents={reserveCents} />
          <p className="text-sm text-mist">
            <Link href={`/auctions/${auction.id}`} className="font-semibold text-electric-300 hover:text-electric-400">
              View the public auction
            </Link>
          </p>
        </div>
      ) : (
        <div className="mt-8 rounded-3xl border border-white/10 bg-navy-900 p-6">
          <AuctionForm
            listingId={listing.id}
            auction={auction ?? undefined}
            reserveCents={reserveCents}
            commissionBps={commissionBps}
            commissionLocked={auction !== null}
          />
        </div>
      )}
    </div>
  );
}
