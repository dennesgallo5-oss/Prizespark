import { Suspense } from "react";
import Link from "next/link";
import { PageFallback } from "@/components/page-fallback";
import { SellerEarnings } from "@/components/seller-earnings";
import { StatusPill } from "@/components/status-pill";
import { auctionPhase, reserveLabel } from "@/lib/auction";
import { formatSimulatedMoney } from "@/lib/money";
import { listingCategoryLabel, listingConditionLabel } from "@/lib/types";
import { requireSeller } from "@/server/auth/session";
import { listOwnReserves, listSellerAuctions } from "@/server/data/auctions";
import { listCommissionRecords, readCommissionSummary } from "@/server/data/commission";
import { listOwnListings } from "@/server/data/listings";

export const metadata = {
  title: "Your listings",
};

export default function SellerDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<PageFallback title="Your listings" />}>
      <SellerDashboard searchParams={searchParams} />
    </Suspense>
  );
}

async function SellerDashboard({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const params = await searchParams;
  const tab = params.tab === "earnings" ? "earnings" : "listings";
  const session = await requireSeller();

  if (tab === "earnings") {
    const [summary, rows] = await Promise.all([
      readCommissionSummary(),
      listCommissionRecords(),
    ]);

    return (
      <div className="mx-auto max-w-6xl px-4 py-12">
        <DashboardTabs tab={tab} />
        <h1 className="mt-6 text-3xl font-semibold text-paper">Earnings</h1>
        <SellerEarnings summary={summary} rows={rows} />
      </div>
    );
  }

  const [listings, auctions, reserves] = await Promise.all([
    listOwnListings(session.userId),
    listSellerAuctions(session.userId),
    listOwnReserves(),
  ]);
  const auctionByListing = new Map(auctions.map((auction) => [auction.listing_id, auction]));

  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <DashboardTabs tab={tab} />
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-paper">Your listings</h1>
          <p className="mt-2 max-w-3xl text-mist">
            Save a draft, publish it, or turn a published listing into a sample auction.
            Bids are simulated. There is still no real payment.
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
                      <Link
                        href={`/sell/listings/${listing.id}/auction`}
                        className="text-electric-300 hover:text-electric-400"
                      >
                        {auctionByListing.has(listing.id) ? "View auction" : "Auction this listing"}
                      </Link>
                    ) : null}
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

      <section className="mt-12">
        <h2 className="text-xl font-semibold text-paper">Your auctions</h2>
        <p className="mt-1 max-w-3xl text-sm text-mist">
          One auction per published listing. Your reserve amount is in this table. Buyers do not see it. It locks after the first bid.
        </p>
        {auctions.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-white/10 bg-navy-900 px-6 py-8 text-mist">
            You have no auctions yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-navy-900 text-mist-dim">
                <tr>
                  <th className="px-4 py-3 font-medium">Listing</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">High bid</th>
                  <th className="px-4 py-3 font-medium">Reserve</th>
                  <th className="px-4 py-3 font-medium">Your reserve</th>
                </tr>
              </thead>
              <tbody>
                {auctions.map((auction) => (
                  <tr key={auction.id} className="border-t border-white/10">
                    <td className="px-4 py-4">
                      <Link
                        href={`/auctions/${auction.id}`}
                        className="font-semibold text-electric-300 hover:text-electric-400"
                      >
                        {auction.listing_title}
                      </Link>
                    </td>
                    <td className="px-4 py-4">
                      <StatusPill status={auctionPhase(auction)} />
                    </td>
                    <td className="px-4 py-4 text-mist">
                      {auction.high_bid_cents === null
                        ? "No bids"
                        : formatSimulatedMoney(auction.high_bid_cents)}
                    </td>
                    <td className="px-4 py-4 text-mist">{reserveLabel(auction)}</td>
                    <td className="px-4 py-4 text-paper">
                      {reserves.has(auction.id)
                        ? formatSimulatedMoney(reserves.get(auction.id) ?? 0)
                        : "None"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function DashboardTabs({ tab }: { tab: "listings" | "earnings" }) {
  const tabClass = (active: boolean) =>
    `rounded-full px-4 py-2 text-sm font-semibold ${
      active ? "bg-electric-500 text-navy-950" : "border border-white/15 text-paper"
    }`;

  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Seller dashboard">
      <Link
        href="/sell"
        className={tabClass(tab === "listings")}
        aria-current={tab === "listings" ? "page" : undefined}
      >
        Listings
      </Link>
      <Link
        href="/sell?tab=earnings"
        className={tabClass(tab === "earnings")}
        aria-current={tab === "earnings" ? "page" : undefined}
      >
        Earnings
      </Link>
    </div>
  );
}
